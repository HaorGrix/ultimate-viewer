import re

with open('src/webview/viewer.js', 'r') as f:
    js = f.read()

old_render = """    async function renderPdfPage(num) {
        isRenderingPage = true;
        const page = await pdfDoc.getPage(num);
        
        // Calculate viewport
        const viewport = page.getViewport({ scale: pdfScale });
        pdfCanvas.height = viewport.height;
        pdfCanvas.width = viewport.width;

        // Render PDF page into canvas context
        const renderContext = {
            canvasContext: pdfCtx,
            viewport: viewport
        };
        
        const renderTask = page.render(renderContext);
        await renderTask.promise;
        isRenderingPage = false;

        // Update page text
        document.getElementById('pdf-page-num').textContent = `Page ${num} of ${pdfDoc.numPages}`;
    }"""

new_render = """    async function renderPdfPage(num) {
        isRenderingPage = true;
        const page = await pdfDoc.getPage(num);
        
        // Calculate viewport
        const viewport = page.getViewport({ scale: pdfScale });
        
        // Use devicePixelRatio for high DPI rendering (Retina displays)
        const outputScale = window.devicePixelRatio || 1;
        
        pdfCanvas.width = Math.floor(viewport.width * outputScale);
        pdfCanvas.height = Math.floor(viewport.height * outputScale);
        pdfCanvas.style.width = Math.floor(viewport.width) + "px";
        pdfCanvas.style.height =  Math.floor(viewport.height) + "px";

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;

        // Render PDF page into canvas context
        const renderContext = {
            canvasContext: pdfCtx,
            transform: transform,
            viewport: viewport
        };
        
        const renderTask = page.render(renderContext);
        await renderTask.promise;
        isRenderingPage = false;

        // Update page text
        document.getElementById('pdf-page-num').textContent = `Page ${num} of ${pdfDoc.numPages}`;
    }"""

js = js.replace(old_render, new_render)

with open('src/webview/viewer.js', 'w') as f:
    f.write(js)
