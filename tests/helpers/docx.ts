// Builds tiny .docx / ZIP files for the spec 0019 tests without any extra
// dependency (node:zlib only). Real Word-like fixtures live in
// tests/fixtures/docx; these builders cover the hostile variants.
import { crc32, deflateRawSync } from "node:zlib";

export type ZipPart = {
  name: string;
  data: Buffer;
  /** Store without compression (default: deflate). */
  stored?: boolean;
  /** Written in the headers instead of the real uncompressed size. */
  declaredSize?: number;
};

/** A minimal ZIP writer (single disk, no ZIP64, no encryption). */
export function buildZip(parts: ZipPart[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const part of parts) {
    const name = Buffer.from(part.name, "utf8");
    const body = part.stored ? part.data : deflateRawSync(part.data);
    const method = part.stored ? 0 : 8;
    const size = part.declaredSize ?? part.data.length;
    const crc = crc32(part.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/>' +
  '<Default Extension="bin" ContentType="application/octet-stream"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  "</Types>";

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";

const drawing = (id: number, descr = `Picture ${id}`) =>
  `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="100000" cy="100000"/>` +
  `<wp:docPr id="${id}" name="Picture ${id}" descr="${descr}"/>` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
  `<pic:pic><pic:blipFill><a:blip r:embed="rId${id}"/></pic:blipFill></pic:pic>` +
  `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

/** A minimal valid .docx: one text paragraph, then one paragraph per image. */
export function buildDocx(
  images: Buffer[],
  extraParts: ZipPart[] = [],
  /** The pictures' description (alt); empty like most real Word files. */
  descr?: string,
): Buffer {
  const rels = images
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.bin"/>`,
    )
    .join("");
  return buildZip([
    { name: "[Content_Types].xml", data: Buffer.from(CONTENT_TYPES) },
    { name: "_rels/.rels", data: Buffer.from(ROOT_RELS) },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>` +
          `<w:p><w:r><w:t>Generated text</w:t></w:r></w:p>` +
          images.map((_, i) => drawing(i + 1, descr)).join("") +
          `</w:body></w:document>`,
      ),
    },
    {
      name: "word/_rels/document.xml.rels",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
      ),
    },
    ...images.map((data, i) => ({
      name: `word/media/image${i + 1}.bin`,
      data,
    })),
    ...extraParts,
  ]);
}

/**
 * A minimal .docx with a hand-written body and word/styles.xml, for tests that
 * depend on Word paragraph styles (e.g. a custom style bold by definition).
 */
export function buildStyledDocx(bodyXml: string, stylesXml: string): Buffer {
  const contentTypes = CONTENT_TYPES.replace(
    "</Types>",
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  );
  return buildZip([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes) },
    { name: "_rels/.rels", data: Buffer.from(ROOT_RELS) },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${bodyXml}</w:body></w:document>`,
      ),
    },
    {
      name: "word/styles.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}>${stylesXml}</w:styles>`,
      ),
    },
    {
      name: "word/_rels/document.xml.rels",
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      ),
    },
  ]);
}

export type AlignedParagraph = {
  text: string;
  /** The `w:jc` value (left, center, right, both, ...); omitted = no `w:jc`. */
  jc?: string;
  /** Word style id, e.g. "Heading1" or "Question". */
  style?: string;
  /** Wrap the text in a bold run. */
  bold?: boolean;
};

const STYLE_DEFINITIONS =
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Question"><w:name w:val="Question"/>' +
  '<w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>';

/** A .docx made of paragraphs with explicit alignment (spec 0021). */
export function buildAlignedDocx(paragraphs: AlignedParagraph[]): Buffer {
  const body = paragraphs
    .map((p) => {
      const props =
        (p.style ? `<w:pStyle w:val="${p.style}"/>` : "") +
        (p.jc ? `<w:jc w:val="${p.jc}"/>` : "");
      const run = `<w:r>${p.bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t>${p.text}</w:t></w:r>`;
      return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${run}</w:p>`;
    })
    .join("");
  return buildStyledDocx(body, STYLE_DEFINITIONS);
}
