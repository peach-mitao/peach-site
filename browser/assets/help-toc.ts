const toc = document.querySelector<HTMLElement>('.help-toc');

if (toc) {
  const links = [...toc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
  const sections = links.map(link => document.getElementById(link.hash.slice(1))!);
  const marker = document.createElement('span');
  marker.className = 'help-toc-marker';
  marker.setAttribute('aria-hidden', 'true');
  toc.prepend(marker);
  toc.setAttribute('data-marker', '');

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let active: HTMLAnchorElement | undefined;
  let followingAnchor = false;
  let frame = 0;

  function moveMarker() {
    if (!active) return;
    const bounds = active.getBoundingClientRect();
    const y = bounds.top - toc!.getBoundingClientRect().top - toc!.clientTop;
    marker.style.height = `${bounds.height}px`;
    marker.style.transform = `translateY(${y}px)`;
  }

  function select(link: HTMLAnchorElement) {
    if (active === link) return;
    active?.removeAttribute('aria-current');
    active = link;
    active.setAttribute('aria-current', 'location');
    moveMarker();
  }

  function followScroll() {
    frame = 0;
    if (followingAnchor) return;
    const next = sections.findIndex(section => section.getBoundingClientRect().top > 128);
    const end = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight;
    select(links[end || next < 0 ? links.length - 1 : Math.max(0, next - 1)]);
  }

  function selectAnchor(link: HTMLAnchorElement) {
    select(link);
    followingAnchor = !reducedMotion.matches && 'onscrollend' in document;
  }

  function followAnchor() {
    const link = links.find(item => item.hash === location.hash);
    if (link) selectAnchor(link);
    else {
      followingAnchor = false;
      followScroll();
    }
  }

  const initial = links.find(item => item.hash === location.hash);
  if (initial) select(initial);
  else followScroll();
  toc.addEventListener('click', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (link) selectAnchor(link);
  });
  window.addEventListener('hashchange', followAnchor);
  document.addEventListener('scrollend', () => { followingAnchor = false; });
  const releaseAnchor = () => { followingAnchor = false; };
  window.addEventListener('wheel', releaseAnchor, { passive: true });
  window.addEventListener('touchmove', releaseAnchor, { passive: true });
  window.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) releaseAnchor();
  });
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(followScroll);
  }, { passive: true });
  new ResizeObserver(moveMarker).observe(toc);
  requestAnimationFrame(() => requestAnimationFrame(() => toc.setAttribute('data-motion-ready', '')));
}
