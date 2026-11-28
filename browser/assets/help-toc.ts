const toc = document.querySelector<HTMLElement>('.help-toc');

if (toc) {
  const links = [...toc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
  const sections = links.map(link => document.getElementById(link.hash.slice(1))!);
  const marker = document.createElement('span');
  marker.className = 'help-toc-marker';
  marker.setAttribute('aria-hidden', 'true');
  toc.prepend(marker);
  toc.setAttribute('data-marker', '');

  let active: HTMLAnchorElement | undefined;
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
    const next = sections.findIndex(section => section.getBoundingClientRect().top > 128);
    const end = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight;
    select(links[end || next < 0 ? links.length - 1 : Math.max(0, next - 1)]);
  }

  function followAnchor() {
    const link = links.find(item => item.hash === location.hash);
    if (link) select(link);
    else followScroll();
  }

  followAnchor();
  window.addEventListener('hashchange', followAnchor);
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(followScroll);
  }, { passive: true });
  new ResizeObserver(moveMarker).observe(toc);
  requestAnimationFrame(() => requestAnimationFrame(() => toc.setAttribute('data-motion-ready', '')));
}
