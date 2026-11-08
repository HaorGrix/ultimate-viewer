// Hand-written PDFs for the annotation tests: an AcroForm with every field type, and a hostile file that
// carries JavaScript actions. Shared by scripts/make-samples.mjs and test/e2e/pdf-annotate.e2e.mjs.

/** Assembles objects (1-based, in order) into a classic-xref PDF. */
function assemble(objects, rootId) {
    let out = '%PDF-1.7\n';
    const offsets = [];
    objects.forEach((body, index) => {
        offsets.push(out.length);
        out += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${rootId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
}

const stream = (dict, content) => `<< ${dict} /Length ${content.length} >>\nstream\n${content}\nendstream`;

/**
 * Two pages, an outline, one existing highlight, and these fields on page 1:
 * text `fullname`, checkbox `agree`, radio `plan` (basic, pro), dropdown `country`, list `colour`.
 * Page 1 text: "Annotate this quarterly revenue line." at the top.
 */
export function formPdf() {
    const objects = [];
    const add = (body) => { objects.push(body); return objects.length; };
    const catalog = add('PLACEHOLDER');
    const pages = add('PLACEHOLDER');
    const page1 = add('PLACEHOLDER');
    const page2 = add('PLACEHOLDER');
    const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const text1 = add(stream('', 'BT /F1 18 Tf 72 720 Td (Annotate this quarterly revenue line.) Tj ET\nBT /F1 12 Tf 72 640 Td (Full name) Tj ET\nBT /F1 12 Tf 72 600 Td (Agree) Tj ET\nBT /F1 12 Tf 72 560 Td (Plan) Tj ET\nBT /F1 12 Tf 72 520 Td (Country) Tj ET\nBT /F1 12 Tf 72 440 Td (Colour) Tj ET'));
    const text2 = add(stream('', 'BT /F1 18 Tf 72 720 Td (Second page of the form sample.) Tj ET'));
    const on = add(stream('/Type /XObject /Subtype /Form /BBox [0 0 20 20]', '0 0 0 rg 4 4 12 12 re f'));
    const off = add(stream('/Type /XObject /Subtype /Form /BBox [0 0 20 20]', 'q Q'));
    const widgetBase = '/Type /Annot /Subtype /Widget /F 4 /P PAGE /MK << /BC [0 0 0] >>';
    const nameField = add(`<< ${widgetBase} /FT /Tx /T (fullname) /V () /DA (/Helv 12 Tf 0 g) /Rect [160 636 420 658] >>`);
    const agree = add(`<< ${widgetBase} /FT /Btn /T (agree) /V /Off /AS /Off /Rect [160 596 180 616] /AP << /N << /Yes ${on} 0 R /Off ${off} 0 R >> >> >>`);
    const plan = add('PLACEHOLDER');
    const planBasic = add(`<< ${widgetBase} /Parent ${plan} 0 R /AS /Off /Rect [160 556 180 576] /AP << /N << /basic ${on} 0 R /Off ${off} 0 R >> >> >>`);
    const planPro = add(`<< ${widgetBase} /Parent ${plan} 0 R /AS /Off /Rect [220 556 240 576] /AP << /N << /pro ${on} 0 R /Off ${off} 0 R >> >> >>`);
    objects[plan - 1] = `<< /FT /Btn /Ff 49152 /T (plan) /V /Off /Kids [${planBasic} 0 R ${planPro} 0 R] >>`;
    const country = add(`<< ${widgetBase} /FT /Ch /Ff 131072 /T (country) /V (Canada) /Opt [(Bangladesh) (Canada) (Denmark)] /DA (/Helv 12 Tf 0 g) /Rect [160 516 420 538] >>`);
    const colour = add(`<< ${widgetBase} /FT /Ch /T (colour) /V (Green) /Opt [(Red) (Green) (Blue)] /DA (/Helv 12 Tf 0 g) /Rect [160 400 420 470] >>`);
    const highlight = add('<< /Type /Annot /Subtype /Highlight /F 4 /P PAGE /Rect [72 714 330 736] /QuadPoints [72 736 330 736 72 714 330 714] /C [1 0.9 0] /Contents (Existing highlight) /T (Reviewer) >>');
    const outlines = add('PLACEHOLDER');
    const outlineA = add('PLACEHOLDER');
    const outlineB = add('PLACEHOLDER');
    objects[outlines - 1] = `<< /Type /Outlines /First ${outlineA} 0 R /Last ${outlineB} 0 R /Count 2 >>`;
    objects[outlineA - 1] = `<< /Title (Form page) /Parent ${outlines} 0 R /Next ${outlineB} 0 R /Dest [${page1} 0 R /Fit] >>`;
    objects[outlineB - 1] = `<< /Title (Second page) /Parent ${outlines} 0 R /Prev ${outlineA} 0 R /Dest [${page2} 0 R /Fit] >>`;
    const widgets = [nameField, agree, planBasic, planPro, country, colour];
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R /Outlines ${outlines} 0 R /PageMode /UseOutlines /AcroForm << /Fields [${[nameField, agree, plan, country, colour].map((n) => `${n} 0 R`).join(' ')}] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv ${font} 0 R >> >> >> >>`;
    objects[pages - 1] = `<< /Type /Pages /Kids [${page1} 0 R ${page2} 0 R] /Count 2 >>`;
    const annots = [...widgets, highlight].map((n) => `${n} 0 R`).join(' ');
    objects[page1 - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R /Helv ${font} 0 R >> >> /Contents ${text1} 0 R /Annots [${annots}] >>`;
    objects[page2 - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${text2} 0 R >>`;
    for (let i = 0; i < objects.length; i++) objects[i] = objects[i].replaceAll('/P PAGE', `/P ${page1} 0 R`);
    return assemble(objects, catalog);
}

/**
 * A PDF whose catalog runs JavaScript on open and whose widget and link carry JavaScript actions.
 * Viewing it must not run any of it. Page text: "Hostile sample page".
 */
export function hostilePdf() {
    const objects = [];
    const add = (body) => { objects.push(body); return objects.length; };
    const catalog = add('PLACEHOLDER');
    const pages = add('PLACEHOLDER');
    const page = add('PLACEHOLDER');
    const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const content = add(stream('', 'BT /F1 18 Tf 72 720 Td (Hostile sample page) Tj ET'));
    const script = "app.alert('script ran'); window.__pdfScriptRan = true;";
    const jsAction = `<< /S /JavaScript /JS (${script}) >>`;
    const button = add(`<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (go) /F 4 /Rect [72 600 200 630] /MK << /CA (Run) /BC [0 0 0] >> /A ${jsAction} /AA << /E ${jsAction} /U ${jsAction} >> >>`);
    const link = add(`<< /Type /Annot /Subtype /Link /Rect [72 700 300 730] /Border [0 0 1] /A ${jsAction} >>`);
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R /OpenAction ${jsAction} /AA << /WC ${jsAction} /WS ${jsAction} >> /Names << /JavaScript << /Names [(boot) ${jsAction}] >> >> /AcroForm << /Fields [${button} 0 R] /DA (/Helv 0 Tf 0 g) >> >>`;
    objects[pages - 1] = `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`;
    objects[page - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R /Annots [${button} 0 R ${link} 0 R] /AA << /O ${jsAction} /C ${jsAction} >> >>`;
    return assemble(objects, catalog);
}

/**
 * One page with one existing annotation of each editable kind, away from the text and from each other:
 * a yellow highlight, a free-text note, an ink stroke and a stamp (a solid red square with its own appearance).
 * Each has a visible appearance stream, so a second copy on the page canvas is easy to see.
 * Page 2 has one more highlight in the same place, for tests that edit a page after scrolling to it.
 * Page text: "Existing annotations sample." at the top of page 1, "Second page of annotations." on page 2.
 */
export function annotatedPdf() {
    const objects = [];
    const add = (body) => { objects.push(body); return objects.length; };
    const catalog = add('PLACEHOLDER');
    const pages = add('PLACEHOLDER');
    const page = add('PLACEHOLDER');
    const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const content = add(stream('', 'BT /F1 18 Tf 72 720 Td (Existing annotations sample.) Tj ET'));
    const hlAp = add(stream('/Type /XObject /Subtype /Form /BBox [72 714 330 736]', '1 0.9 0 rg 72 714 258 22 re f'));
    const highlight = add(`<< /Type /Annot /Subtype /Highlight /F 4 /P ${page} 0 R /Rect [72 714 330 736] /QuadPoints [72 736 330 736 72 714 330 714] /C [1 0.9 0] /Contents (Existing highlight) /T (Reviewer) /AP << /N ${hlAp} 0 R >> >>`);
    const ftAp = add(stream(`/Type /XObject /Subtype /Form /BBox [100 500 300 540] /Resources << /Font << /Helv ${font} 0 R >> >>`, '0 0 1 rg 100 500 200 40 re f BT /Helv 14 Tf 1 1 1 rg 106 514 Td (Existing note) Tj ET'));
    const freeText = add(`<< /Type /Annot /Subtype /FreeText /F 4 /P ${page} 0 R /Rect [100 500 300 540] /Contents (Existing note) /DA (/Helv 14 Tf 1 1 1 rg) /T (Reviewer) /AP << /N ${ftAp} 0 R >> >>`);
    const inkAp = add(stream('/Type /XObject /Subtype /Form /BBox [100 380 300 440]', '0 0.6 0 RG 6 w 100 380 m 200 440 l 300 380 l S'));
    const ink = add(`<< /Type /Annot /Subtype /Ink /F 4 /P ${page} 0 R /Rect [97 377 303 443] /InkList [[100 380 200 440 300 380]] /C [0 0.6 0] /BS << /W 6 >> /Contents (Existing drawing) /T (Reviewer) /AP << /N ${inkAp} 0 R >> >>`);
    const stAp = add(stream('/Type /XObject /Subtype /Form /BBox [100 250 160 310]', '1 0 0 rg 100 250 60 60 re f'));
    const stamp = add(`<< /Type /Annot /Subtype /Stamp /F 20 /P ${page} 0 R /Rect [100 250 160 310] /Contents (Existing stamp) /T (Reviewer) /AP << /N ${stAp} 0 R >> >>`);
    const content2 = add(stream('', 'BT /F1 18 Tf 72 720 Td (Second page of annotations.) Tj ET'));
    const page2 = add('PLACEHOLDER');
    const highlight2 = add(`<< /Type /Annot /Subtype /Highlight /F 4 /P ${page2} 0 R /Rect [72 714 330 736] /QuadPoints [72 736 330 736 72 714 330 714] /C [1 0.9 0] /Contents (Second highlight) /T (Reviewer) /AP << /N ${hlAp} 0 R >> >>`);
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
    objects[pages - 1] = `<< /Type /Pages /Kids [${page} 0 R ${page2} 0 R] /Count 2 >>`;
    objects[page - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R /Annots [${highlight} 0 R ${freeText} 0 R ${ink} 0 R ${stamp} 0 R] >>`;
    objects[page2 - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content2} 0 R /Annots [${highlight2} 0 R] >>`;
    return assemble(objects, catalog);
}
