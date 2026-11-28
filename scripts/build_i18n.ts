export interface Locale {attributes?:Record<string,Record<string,string>>;text:Record<string,string>;runtime?:Record<string,string>;pages?:Record<string,string>;overrides?:Record<string,string>;overrideSources?:Record<string,string>}
export interface TranslationBinding {key:string;from:number;to:number;valueFrom:number;valueTo:number}
interface TranslationReport {missing:Set<string>;used:Set<string>;bindings?:TranslationBinding[]}
// 由中文页生成其他语言的页面。中文 HTML 是唯一手编源，译文按原文片段保存在 i18n/<语言>.json。
// 文字节点与可读属性按整段原文查表；带 translate="no" 的子树连同属性保留原文。脚本里的动态文案用 t('原文')，
// 生成的页面注入 window.PEACH_I18N 供脚本查表。中文改动后缺译或多余的译文都会让检查失败。
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { englishCreditNames } from './build_credits.ts';
const defaultRoot = fileURLToPath(new URL('../', import.meta.url));
const CJK = /[　-〿぀-ヿ㐀-鿿＀-￯]/;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TEXT_ATTRIBUTES = new Set(['alt', 'title', 'aria-label', 'placeholder', 'content', 'data-label', 'data-say', 'data-title', 'data-done']);
const TAG = String.raw `<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>`;
const TOKENS = new RegExp(String.raw `<!--[\s\S]*?-->|<![^>]*>|<(script|style)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>|${TAG}|[^<]+|<`, 'g');
const ATTRIBUTE = /(\s)([^\s=/>]+)(\s*=\s*)("([^"]*)"|'([^']*)')/g;
const RUNTIME_CALL = /\bt\((['"])((?:(?!\1)[^\\\n])*)\1\)/g;
const escapeAttribute = (value: string, quote: string) => value.replaceAll('&', '&amp;').replaceAll(quote, quote === '"' ? '&quot;' : '&#39;')
    .replaceAll('&amp;amp;', '&amp;').replace(/&amp;(#?\w+;)/g, '&$1');
function translateTag(tag: string, locale: Locale, report: TranslationReport, skip: boolean) {
    if (skip)
        return tag;
    return tag.replace(ATTRIBUTE, (all, space, name, equals, quoted, double, single) => {
        const quote = double === undefined ? "'" : '"';
        const value = double ?? single;
        const mapped = locale.attributes?.[name]?.[value];
        if (mapped !== undefined)
            return `${space}${name}${equals}${quote}${escapeAttribute(mapped, quote)}${quote}`;
        if (!TEXT_ATTRIBUTES.has(name) || !CJK.test(value))
            return all;
        report.used.add(value);
        if (!Object.hasOwn(locale.text, value)) {
            report.missing.add(value);
            return all;
        }
        return `${space}${name}${equals}${quote}${escapeAttribute(locale.text[value], quote)}${quote}`;
    });
}
export function translateHtml(html: string, locale: Locale, report: TranslationReport = { missing: new Set(), used: new Set() }) {
    const stack = [{ name: '#root', skip: false }];
    let out = '';
    for (const [token, raw] of html.matchAll(TOKENS)) {
        const skip = stack.at(-1)!.skip;
        if (raw || token.startsWith('<!') || token === '<') {
            out += token;
            continue;
        }
        if (token.startsWith('</')) {
            const name = token.slice(2).match(/^[^\s>]+/)![0].toLowerCase();
            const index = stack.findLastIndex((entry) => entry.name === name);
            if (index > 0)
                stack.length = index;
            out += token;
            continue;
        }
        if (token.startsWith('<')) {
            const name = token.slice(1).match(/^[^\s/>]+/)![0].toLowerCase();
            if (!VOID.has(name) && !token.endsWith('/>'))
                stack.push({ name, skip: skip || /\stranslate\s*=\s*["']?no\b/i.test(token) });
            let tag = translateTag(token, locale, report, skip);
            if (name === 'body')
                tag = tag.replace(/\sdata-copy-overrides=("[^"]*"|'[^']*')/, '');
            // 改字高亮只用于中文源的编辑预览，外语页不带。
            tag = tag.replace(/\sdata-copy-draft(?=[\s>/])/, '');
            out += tag;
            continue;
        }
        const [, before, core, after] = token.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
        const from=out.length;
        if (skip || !core || !(Object.hasOwn(locale.text, core) || CJK.test(core))) {
            out += token;
            if(!skip&&core)report.bindings?.push({key:core,from,to:out.length,valueFrom:from+before.length,valueTo:out.length-after.length});
            continue;
        }
        report.used.add(core);
        if (!Object.hasOwn(locale.text, core)) {
            report.missing.add(core);
            out += token;
            report.bindings?.push({key:core,from,to:out.length,valueFrom:from+before.length,valueTo:out.length-after.length});
            continue;
        }
        // 中文在西文词两侧留空格；译文以标点开头时去掉前面的空格。
        const text = locale.text[core];
        const lead=/^[.,;:!?)]/.test(text)?'':before;
        out += lead + text + after;
        report.bindings?.push({key:core,from,to:out.length,valueFrom:from+lead.length,valueTo:from+lead.length+text.length});
    }
    return out;
}
export function sourceCopyOverrides(html:string):Record<string,string>{
    const body=html.match(/<body\b[^>]*>/)?.[0]||'',value=body.match(/\sdata-copy-overrides=(?:"([^"]*)"|'([^']*)')/);
    if(!value)return {};
    return JSON.parse((value[1]??value[2]).replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
}
export function finishTranslation(translated:string,locale:Locale,source?:string,report?:TranslationReport){
    const runtime=JSON.stringify(locale.runtime||{}).replaceAll('<','\\u003c');
    let html=translated.replace('</head>',`<script>window.PEACH_I18N=${runtime}</script>\n</head>`);
    const overrides:Record<string,string>={...locale.overrides};
    if(source!==undefined){
        for(const key of Object.keys(locale.overrideSources||{}))delete overrides[key];
        for(const [key,value] of Object.entries(sourceCopyOverrides(source))){
            const text=locale.overrideSources?.[key]===value?locale.overrides?.[key]:undefined;
            if(value===''){overrides[key]='';continue}
            if(text!==undefined){overrides[key]=text;continue}
            if(!CJK.test(value)){overrides[key]=value;continue}
            report?.missing.add(`动态文案 ${key}: ${value}`);overrides[key]=value;
        }
    }
    if(Object.keys(overrides).length){
        const attribute=escapeAttribute(JSON.stringify(overrides),'"').replaceAll('<','&lt;').replaceAll('>','&gt;');
        html=html.replace(/<body\b/,()=>'<body data-copy-overrides="'+attribute+'"');
    }
    return html;
}
async function scriptSources(root:string) {
    const files: string[] = [];
    async function walk(directory: string) {
        for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
            const relative = path.posix.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (!['vendor', 'en'].includes(entry.name))
                    await walk(relative);
            }
            else if (/\.(m?js|html)$/.test(entry.name))
                files.push(relative);
        }
    }
    await walk('site');
    return files;
}
export async function loadLocaleSource(projectRoot: string, source: string, code: string) {
    const html = (await readFile(path.join(projectRoot, 'site', source), 'utf8')).replaceAll('\r\n', '\n');
    return code === 'en' && source === 'credits/index.html' ? englishCreditNames(projectRoot, html) : html;
}

export async function buildLocale(code: string, { write = false, projectRoot = defaultRoot } = {}) {
    const root=projectRoot;
    const locale: Locale & {pages:Record<string,string>;runtime:Record<string,string>} = JSON.parse(await readFile(path.join(root, 'i18n', `${code}.json`), 'utf8'));
    const report: TranslationReport & {runtimeMissing:Set<string>;runtimeUsed:Set<string>;stale:string[];changed:string[]} = { missing: new Set(), used: new Set(), runtimeMissing: new Set(), runtimeUsed: new Set(), stale: [], changed: [] };
    for (const [source, target] of Object.entries(locale.pages)) {
        // 签出可能是 CRLF；统一按 LF 生成与比较。
        const html = await loadLocaleSource(root, source, code);
        const banner = `<!-- 由 scripts/build_i18n.ts 从 site/${source} 生成，译文在 i18n/${code}.json；不要直接编辑本文件。 -->\n`;
        const translated = finishTranslation(translateHtml(html, locale, report),locale,html,report)
            .replace(/^<!doctype html>\n/i, match => match + banner);
        const file = path.join(root, 'site', target);
        const current = (await readFile(file, 'utf8').catch(() => null))?.replaceAll('\r\n', '\n');
        if (current !== translated) {
            report.changed.push(target);
            if (write) {
                await mkdir(path.dirname(file), { recursive: true });
                await writeFile(file, translated);
            }
        }
    }
    for (const file of await scriptSources(root)) {
        for (const [, , text] of (await readFile(path.join(root, file), 'utf8')).matchAll(RUNTIME_CALL)) {
            report.runtimeUsed.add(text);
            if (!Object.hasOwn(locale.runtime, text))
                report.runtimeMissing.add(text);
        }
    }
    report.stale = [...Object.keys(locale.text).filter(key => !report.used.has(key)).map(key => `text: ${key}`),
        ...Object.keys(locale.runtime).filter(key => !report.runtimeUsed.has(key)).map(key => `runtime: ${key}`)];
    return report;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const check = process.argv.includes('--check');
    let failed = false;
    for (const code of ['en'] as const) {
        const report: TranslationReport & {runtimeMissing:Set<string>;runtimeUsed:Set<string>;stale:string[];changed:string[]} = await buildLocale(code, { write: !check });
        const problems = [...[...report.missing].map(text => `缺少译文：${text}`), ...[...report.runtimeMissing].map(text => `缺少脚本译文：${text}`),
            ...report.stale.map(text => `译文不再使用：${text}`), ...(check ? report.changed.map(file => `页面需要重新生成：site/${file}`) : [])];
        for (const problem of problems)
            console.error(`[${code}] ${problem}`);
        if (problems.length)
            failed = true;
        else if (!check)
            console.log(`[${code}] ${report.changed.length ? '已生成 ' + report.changed.join('、') : '页面已是最新'}`);
    }
    if (failed) {
        console.error('补齐或删除 i18n/<语言>.json 中的译文后，运行 npm run i18n 重新生成页面。');
        process.exit(1);
    }
}
