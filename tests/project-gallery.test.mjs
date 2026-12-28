import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const manifest = JSON.parse(read('new-launches/project-gallery.json'));
const selection = JSON.parse(read('new-launches/project-gallery-selection.json'));
const projects = JSON.parse(read('new-launches/projects.json')).projects;

test('the gallery manifest records the usage permission and source', () => {
  assert.match(manifest.permission, /Joe Tay confirmed/);
  assert.match(manifest.source, /ERA/);
});

test('every gallery image exists in both sizes, with alt text', () => {
  for (const [slug, entry] of Object.entries(manifest.projects)) {
    assert.ok(projects.some((project) => project.slug === slug), `${slug} is not a project`);
    for (const image of entry.images) {
      for (const size of ['lg', 'sm', 'md']) {
        const file = `new-launches/img/gallery/${slug}/${image.file}-${size}.webp`;
        assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} missing`);
      }
      assert.ok(image.alt && image.alt.length > slug.length, `${slug}/${image.file}: alt text missing`);
      assert.ok(['render', 'showflat', 'photo', 'site-plan'].includes(image.kind), `${slug}/${image.file}: unknown kind ${image.kind}`);
      // Only developer renders may be described as artist's impressions.
      assert.equal(/artist's impression/.test(image.alt), image.kind === 'render', `${slug}/${image.file}: alt text and kind disagree`);
    }
    assert.ok(fs.existsSync(path.join(ROOT, `new-launches/img/gallery/${slug}/og.jpg`)), `${slug}: og.jpg missing`);
    assert.ok(fs.existsSync(path.join(ROOT, `new-launches/img/gallery/${slug}/card-600.webp`)), `${slug}: card image missing`);
  }
});

test('the manifest was built from the committed selection', () => {
  assert.deepEqual(Object.keys(manifest.projects).sort(), Object.keys(selection.projects).filter((slug) => selection.projects[slug].images.length).sort());
  for (const [slug, entry] of Object.entries(manifest.projects)) {
    assert.deepEqual(entry.images.map((image) => image.sourceUrl), selection.projects[slug].images.map((image) => image.url), `${slug}: rebuild the gallery`);
  }
});

test('gallery pages render every image, use a self-hosted hero and share image, and never hotlink the broker CDN', () => {
  for (const project of projects) {
    const html = read(`new-launches/${project.slug}.html`);
    assert.doesNotMatch(html, /img\.singmap\.com/, `${project.slug} still hotlinks img.singmap.com`);
    const entry = manifest.projects[project.slug];
    if (!entry) continue;
    assert.equal((html.match(/data-gallery-item/g) || []).length, entry.images.length, `${project.slug}: gallery count`);
    if (html.includes('data-launch-design="pilot"')) {
      const hero = html.match(/<section class="project-hero project-pilot-hero"[\s\S]*?<\/section>/)?.[0];
      assert.ok(hero?.includes(`src="/new-launches/img/gallery/${project.slug}/${entry.images[0].file}-lg.webp"`), `${project.slug}: self-hosted pilot hero`);
    } else {
      assert.match(html, new RegExp(`--bg-image:url\\('/new-launches/img/gallery/${project.slug}/`), `${project.slug}: hero photo`);
    }
    assert.match(html, new RegExp(`og:image" content="https://joetay\\.com/new-launches/img/gallery/${project.slug}/og\\.jpg"`), `${project.slug}: og:image`);
    assert.match(html, /src="project-gallery\.js"/, `${project.slug}: lightbox script`);
  }
});

test('only visible tiles request thumbnails and every slide has a usable link without scripting', () => {
  for (const [slug, { images }] of Object.entries(manifest.projects)) {
    const html = read(`new-launches/${slug}.html`);
    const section = html.match(/<section class="project-gallery-wrap[^>]*>[\s\S]*?<\/section>/)[0];
    const links = [...section.matchAll(/<a ([^>]*data-gallery-item[^>]*)>([\s\S]*?)<\/a>/g)];
    assert.equal(links.length, images.length, slug);
    assert.equal((section.match(/<img /g) || []).length, Math.min(6, images.length), slug);
    assert.doesNotMatch(section, /\bhidden(?:\s|>)/);
    for (const [index, image] of images.entries()) {
      const [, attrs, content] = links[index];
      const href = `/new-launches/img/gallery/${slug}/${image.file}-lg.webp`;
      assert.ok(attrs.includes(`href="${href}"`), `${slug}: slide ${index + 1} out of order`);
      const label = image.alt.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      if (index < 6) assert.ok(content.includes(`alt="${label}"`), href);
      else {
        assert.ok(attrs.includes(`data-gallery-caption="${label}"`), href);
        assert.ok(content.replace(/<[^>]*>/g, '').trim(), href);
        assert.doesNotMatch(content, /<img/);
      }
    }
    const plan = images.find(image => image.kind === 'site-plan');
    if (plan) {
      const shortcut = section.match(/<a class="project-gallery-plan"[^>]*>View site plan/)[0];
      assert.ok(shortcut.includes(`href="/new-launches/img/gallery/${slug}/${plan.file}-lg.webp"`));
      assert.match(shortcut, /target="_blank" rel="noopener"/);
    }
    const extra = links.slice(6).filter(([, attrs]) => !attrs.includes('project-gallery-plan'));
    const list = section.match(/<details class="project-gallery-more">([\s\S]*?)<\/details>/)?.[1];
    if (!extra.length) assert.equal(list, undefined, slug);
    else {
      assert.ok(list.includes(`<summary>${extra.length} more image${extra.length === 1 ? '' : 's'}</summary>`), slug);
      assert.ok(extra.every(([link]) => list.includes(link)), slug);
    }
  }
});

test('named images and the full-size plan keep their captions and place in the viewer', () => {
  const slide = (file, label, target = '') => Object.assign(new EventTarget(), {
    target,
    querySelector: () => file === '01' ? { alt: label } : null,
    getAttribute: key => key === 'href' ? file + '.webp' : label,
  });
  const links = [slide('01', 'Pool'), slide('02', 'Roof terrace'), slide('03', 'Site plan', '_blank')];
  const image = {}, caption = {};
  const buttons = { '.is-close': new EventTarget(), '.is-next': new EventTarget(), '.is-prev': new EventTarget() };
  const dialog = Object.assign(new EventTarget(), {
    setAttribute() {},
    querySelector: key => ({ img: image, figcaption: caption, ...buttons })[key],
    showModal() { this.open = true; },
    close() { this.open = false; },
  });
  const document = { querySelectorAll: () => links, createElement: () => dialog, body: { appendChild() {} } };
  vm.runInNewContext(read('new-launches/project-gallery.js'), { document, HTMLDialogElement: function () {} });
  assert.match(dialog.innerHTML, /<figcaption aria-live="polite"/);
  const click = (target, props) => target.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), props));
  assert.equal(click(links[2]), true, 'site plan uses the native link');
  assert.equal(click(links[1], { metaKey: true }), true, 'modified click keeps browser behaviour');
  assert.equal(click(links[1]), false);
  assert.equal(dialog.open, true);
  assert.equal(caption.textContent, 'Roof terrace · 2 of 3');
  click(buttons['.is-next']);
  assert.equal(image.src, '03.webp');
  assert.equal(caption.textContent, 'Site plan · 3 of 3');
  click(buttons['.is-next']);
  assert.equal(caption.textContent, 'Pool · 1 of 3');
  click(buttons['.is-close']);
  assert.equal(dialog.open, false);
});

test('phones get a photo and map close to the size they show', () => {
  for (const [slug, entry] of Object.entries(manifest.projects)) {
    const html = read(`new-launches/${slug}.html`);
    const tags = [...html.matchAll(/data-gallery-item[^>]*><img ([^>]*)>/g)].map((m) => m[1]);
    for (const [index, image] of entry.images.slice(0, 6).entries()) {
      for (const width of [360, 540]) {
        const file = `/new-launches/img/gallery/${slug}/${image.file}-${width}.webp`;
        assert.ok(fs.existsSync(path.join(ROOT, file.slice(1))), `${file} missing`);
        assert.ok(tags[index].includes(`${file} ${width}w`), `${slug}/${image.file}: ${width}px copy not offered`);
      }
      // The featured photo is two columns wide on a desktop, so it must not be sized like the rest.
      assert.match(tags[index], index === 0 ? /782px"/ : /384px"/);
    }
    if (html.includes(`/new-launches/img/maps/${slug}.webp 1200w`)) for (const width of [640, 750]) assert.ok(html.includes(`/new-launches/img/maps/${slug}-${width}.webp ${width}w`), `${slug}: ${width}px map`);
  }
});
