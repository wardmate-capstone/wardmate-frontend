/** Read the UTF-8 HTML part used by Word documents with an MHTML altChunk. */
export async function readDocxEmbeddedHtml(bytes: ArrayBuffer): Promise<string | undefined> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const parser = new DOMParser();
  const main = await zip.file('word/document.xml')?.async('string');
  const rels = await zip.file('word/_rels/document.xml.rels')?.async('string');
  if (!main || !rels) return;

  const chunk = parser.parseFromString(main, 'application/xml').getElementsByTagNameNS('*', 'altChunk')[0];
  const id = chunk?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (!id) return;
  const relation = Array.from(parser.parseFromString(rels, 'application/xml').getElementsByTagNameNS('*', 'Relationship'))
    .find(node => node.getAttribute('Id') === id && node.getAttribute('Type')?.endsWith('/aFChunk'));
  const target = relation?.getAttribute('Target');
  if (!target || relation?.getAttribute('TargetMode') === 'External') return;
  const path = new URL(target, 'https://docx.invalid/word/document.xml');
  if (path.origin !== 'https://docx.invalid' || !/\.mht(?:ml)?$/i.test(path.pathname)) return;
  const mime = await zip.file(decodeURIComponent(path.pathname.slice(1)))?.async('string');
  if (!mime) return;

  const boundary = mime.match(/\bboundary\s*=\s*(?:"([^"]+)"|([^\s;]+))/i);
  if (!boundary) return;
  const marker = `--${boundary[1] ?? boundary[2]}`;
  for (const part of mime.replace(/\r\n/g, '\n').split(`\n${marker}\n`).slice(1)) {
    const separator = part.indexOf('\n\n');
    if (separator < 0) continue;
    const headers = part.slice(0, separator);
    if (!/^Content-Type:\s*text\/html\b/im.test(headers)) continue;
    const html = part.slice(separator + 2).split(`\n${marker}--`)[0];
    if (/^Content-Transfer-Encoding:\s*quoted-printable\s*$/im.test(headers)) {
      return html.replace(/=\n/g, '').replace(/(?:=[0-9a-f]{2})+/gi, encoded =>
        new TextDecoder().decode(Uint8Array.from(encoded.slice(1).split('='), byte => parseInt(byte, 16))));
    }
  }
}

/** Copy only inert formatting and text. Embedded HTML cannot load or navigate anywhere. */
export function appendDocxEmbeddedHtml(destination: HTMLElement, html: string) {
  const document = destination.ownerDocument;
  const template = document.createElement('template');
  template.innerHTML = html;
  const allowed = new Set('p div span br strong b em i u s sub sup h1 h2 h3 h4 h5 h6 table caption thead tbody tfoot tr td th ul ol li hr'.split(' '));
  function copy(source: Node, parent: HTMLElement) {
    if (source.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(source.textContent ?? ''));
    } else if (source.nodeType === Node.ELEMENT_NODE) {
      const element = source as Element;
      const tag = element.localName;
      if (tag === 'a') {
        parent.append(document.createTextNode(element.textContent ?? ''));
        return;
      }
      if (!allowed.has(tag)) return;
      const clean = document.createElement(tag);
      for (const attr of ['colspan', 'rowspan']) {
        const value = element.getAttribute(attr);
        if ((tag === 'td' || tag === 'th') && value && /^[1-9]\d?$/.test(value)) clean.setAttribute(attr, value);
      }
      element.childNodes.forEach(child => copy(child, clean));
      parent.append(clean);
    }
  }
  template.content.childNodes.forEach(child => copy(child, destination));
}
