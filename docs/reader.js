const root = new URL('.', document.currentScript.src);
const home = new URL('index.html', root);
const page = new URL(location.pathname, location.href);
const fallback = document.querySelector('[data-manual-contents]');
const template = document.createElement('template');
template.innerHTML = `<header class="reader-bar">
<div class="history"><button type="button" data-history="back" aria-label="Back" title="Back"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m11.5 5-5 5 5 5"/></svg></button><button type="button" data-history="forward" aria-label="Forward" title="Forward"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m8.5 5 5 5-5 5"/></svg></button></div>
<nav aria-label="Breadcrumb"><span>0xM0SS Manual</span></nav>
<button type="button" popovertarget="manual-index" aria-label="Topic index" title="Topic index"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M12 4v12"/></svg></button>
</header>
<nav id="manual-index" popover class="reader-index" aria-label="Manual index"></nav>`;
const fragment = template.content;
const crumbs = fragment.querySelector('[aria-label="Breadcrumb"]');
const chapters = fragment.querySelector('.reader-index');

function link(label, href) {
    const anchor = document.createElement('a');
    anchor.textContent = label;
    anchor.href = href;
    return anchor;
}

for (const { id, title, topics } of manualCatalog) {
    const chapter = document.createElement('div');
    chapter.className = 'chapter';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = title;
    const panel = document.createElement('div');
    panel.id = 'topics-' + id;
    panel.hidden = true;
    for (const [path, label] of topics) {
        const url = new URL(path, root);
        if (url.href !== page.href) {
            panel.append(link(label, url));
            continue;
        }

        panel.hidden = false;
        const current = document.createElement('span');
        current.setAttribute('aria-current', 'page');
        current.textContent = label;
        panel.append(current);
        for (const heading of document.querySelectorAll('main h2[id]')) {
            const section = link(heading.textContent, '#' + heading.id);
            section.className = 'section-link';
            panel.append(section);
        }

        const separator = document.createElement('i');
        separator.setAttribute('aria-hidden', 'true');
        separator.textContent = '/';
        crumbs.replaceChildren(link('0xM0SS Manual', home), separator, link(title, home.href + '#' + id));
    }
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', String(!panel.hidden));
    chapter.append(button, panel);
    chapters.append(chapter);
}
fallback.replaceWith(fragment);

const index = document.querySelector('.reader-index');
const toggle = document.querySelector('[popovertarget="manual-index"]');
const back = document.querySelector('[data-history="back"]');
const forward = document.querySelector('[data-history="forward"]');

back.addEventListener('click', () => history.back());
forward.addEventListener('click', () => history.forward());
index.addEventListener('click', event => {
    const chapter = event.target.closest('.chapter > button');
    if (chapter) {
        const panel = document.getElementById(chapter.getAttribute('aria-controls'));
        const opening = panel.hidden;
        const previous = index.querySelector('.chapter > [aria-expanded="true"]');
        if (previous && previous !== chapter) {
            previous.setAttribute('aria-expanded', 'false');
            document.getElementById(previous.getAttribute('aria-controls')).hidden = true;
        }
        panel.hidden = !opening;
        chapter.setAttribute('aria-expanded', String(opening));
        chapter.scrollIntoView({block: 'nearest', container: 'nearest'});
    }
    if (event.target.closest('a')) index.hidePopover();
});
index.addEventListener('toggle', () => {
    toggle.setAttribute('aria-expanded', String(index.matches(':popover-open')));
});

// Local files may have opaque origins. Only use Navigation API availability
// when it exposes this entry. Electron supplies its native history state.
function refreshHistory() {
    if (!window.navigation?.currentEntry || navigation.currentEntry.index < 0) return;
    back.disabled = !navigation.canGoBack;
    forward.disabled = !navigation.canGoForward;
}
refreshHistory();
window.navigation?.addEventListener('currententrychange', refreshHistory);
window.addEventListener('pageshow', refreshHistory);
