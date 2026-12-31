const { google } = require('googleapis');
const { Readable } = require('stream');

function createDriveClient() {
    const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        process.env.GOOGLE_REDIRECT_URI
    );
    oauth2Client.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
    return google.drive({ version: 'v3', auth: oauth2Client });
}

async function uploadCV(buffer, originalName, mimeType) {
    const drive = createDriveClient();
    const response = await drive.files.create({
        requestBody: {
            name: originalName,
            parents: [process.env.GOOGLE_DRIVE_FOLDER_ID],
        },
        media: {
            mimeType,
            body: Readable.from(buffer),
        },
        fields: 'id,name',
    });
    return response.data; // { id, name }
}

async function getFileMetadata(fileId) {
    const drive = createDriveClient();
    const response = await drive.files.get({
        fileId,
        fields: 'id,name,mimeType',
    });
    return response.data;
}

async function getFileStream(fileId) {
    const drive = createDriveClient();
    const response = await drive.files.get(
        { fileId, alt: 'media' },
        { responseType: 'stream' }
    );
    return response.data;
}

async function deleteCV(fileId) {
    const drive = createDriveClient();
    await drive.files.delete({ fileId });
}

module.exports = { uploadCV, getFileMetadata, getFileStream, deleteCV };
