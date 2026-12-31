const { PDFParse } = require('pdf-parse');
const mammoth      = require('mammoth');

const MIN_USEFUL_LENGTH = 100;

async function extractTextFromBuffer(buffer, mimeType) {
    try {
        if (mimeType === 'application/pdf') {
            return await extractFromPdf(buffer);
        }

        if (
            mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
            mimeType === 'application/msword'
        ) {
            return await extractFromWord(buffer);
        }

        console.warn(`[CVParser] Unsupported mime type "${mimeType}". Cannot extract text.`);
        return '';
    } catch (err) {
        console.error('[CVParser] Unexpected error during text extraction:', err.message);
        return '';
    }
}

async function extractFromPdf(buffer) {
    const parser = new PDFParse({ data: buffer });
    try {
        const result = await parser.getText();
        const text   = (result.text || '').trim();

        if (text.length < MIN_USEFUL_LENGTH) {
            console.warn('[CVParser] PDF text extraction returned very little content — likely a scanned image PDF.');
            return '';
        }

        return text;
    } catch (err) {
        console.error('[CVParser] PDF parsing failed:', err.message);
        return '';
    } finally {
        await parser.destroy().catch(() => {});
    }
}

async function extractFromWord(buffer) {
    try {
        const result = await mammoth.extractRawText({ buffer });

        if (result.messages && result.messages.length > 0) {
            result.messages.forEach(msg => {
                if (msg.type === 'error') {
                    console.warn('[CVParser] Mammoth warning:', msg.message);
                }
            });
        }

        const text = (result.value || '').trim();

        if (text.length < MIN_USEFUL_LENGTH) {
            console.warn('[CVParser] Word document text extraction returned very little content.');
            return '';
        }

        return text;
    } catch (err) {
        console.error('[CVParser] Word document parsing failed:', err.message);
        return '';
    }
}

module.exports = { extractTextFromBuffer };
