const { google } = require('googleapis');
const fs         = require('fs');
const path       = require('path');

const SCOPES       = ['https://www.googleapis.com/auth/drive.file'];
const REDIRECT_URI = 'http://localhost:3000/api/career/google/callback';
const ENV_PATH     = path.resolve(__dirname, '../../.env');

function buildOAuth2Client() {
    return new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        REDIRECT_URI
    );
}

function googleAuthHandler(req, res) {
    const oauth2Client = buildOAuth2Client();
    const url = oauth2Client.generateAuthUrl({
        access_type : 'offline',
        prompt      : 'consent',
        scope       : SCOPES,
    });
    res.redirect(url);
}

async function googleCallbackHandler(req, res) {
    const { code, error } = req.query;

    if (error) {
        return res.status(400).send(`<pre>OAuth error: ${error}</pre>`);
    }
    if (!code) {
        return res.status(400).send('<pre>No authorization code received.</pre>');
    }

    try {
        const oauth2Client = buildOAuth2Client();
        const { tokens }   = await oauth2Client.getToken(code);

        if (!tokens.refresh_token) {
            return res.status(200).send(`
<html><body style="font-family:monospace;padding:2rem;background:#fff3cd;color:#856404">
<h2>No Refresh Token Returned</h2>
<p>Google did not return a refresh_token. This means the app already has consent from this account.</p>
<ol>
  <li>Go to <a href="https://myaccount.google.com/permissions" target="_blank">myaccount.google.com/permissions</a></li>
  <li>Find and revoke access for your OAuth app</li>
  <li>Visit <a href="/api/career/google/auth">/api/career/google/auth</a> again</li>
</ol>
</body></html>`);
        }

        // Read .env, replace GOOGLE_REFRESH_TOKEN line, write back
        const envContent    = fs.readFileSync(ENV_PATH, 'utf8');
        const updatedContent = envContent.replace(
            /^GOOGLE_REFRESH_TOKEN=.*$/m,
            `GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`
        );

        if (updatedContent === envContent) {
            // Line didn't exist — append it
            fs.writeFileSync(ENV_PATH, envContent.trimEnd() + `\nGOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`, 'utf8');
        } else {
            fs.writeFileSync(ENV_PATH, updatedContent, 'utf8');
        }

        // Update in-memory so current process reflects the change
        process.env.GOOGLE_REFRESH_TOKEN = tokens.refresh_token;

        return res.status(200).send(`
<html><body style="font-family:sans-serif;padding:2rem;background:#f0fdf4;color:#166534">
<h2>&#10003; Refresh Token Updated</h2>
<p><strong>.env</strong> file successfully updated with the new <code>GOOGLE_REFRESH_TOKEN</code>.</p>
<p style="color:#374151">Next steps:</p>
<ol style="color:#374151">
  <li>Restart the backend server so the new token loads from .env</li>
  <li>Remove the temporary OAuth routes from <code>career.route.js</code> and delete <code>googleOAuth.temp.js</code></li>
</ol>
</body></html>`);

    } catch (err) {
        console.error('[GoogleOAuth] Token exchange error:', err.message);
        return res.status(500).send(`<pre>Token exchange failed: ${err.message}</pre>`);
    }
}

module.exports = { googleAuthHandler, googleCallbackHandler };
