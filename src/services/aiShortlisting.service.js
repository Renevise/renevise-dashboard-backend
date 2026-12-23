const Anthropic = require('@anthropic-ai/sdk');

const SHORTLIST_THRESHOLD  = 60;
const MODEL                = 'claude-sonnet-4-6';
const MAX_CV_TEXT_CHARS    = 8000;
const MIN_CV_TEXT_LENGTH   = 100;

function buildScreeningPrompt(cvText, position) {
    const truncatedCv = cvText.length > MAX_CV_TEXT_CHARS
        ? cvText.slice(0, MAX_CV_TEXT_CHARS) + '\n[CV truncated for analysis]'
        : cvText;

    const qualPart = position.qualifications?.trim()
        ? `\nPreferred Qualifications:\n${position.qualifications}`
        : '';

    return `You are a professional CV screening assistant. Your task is to evaluate how well a candidate's CV matches a specific job position based solely on professional qualifications.

CRITICAL RULES — you MUST follow these:
- Evaluate ONLY: technical skills, work experience, years of experience, education, certifications, and specific technologies mentioned in the job requirements.
- Do NOT consider, infer, comment on, or factor in: candidate name, gender, age, nationality, ethnicity, religion, marital status, physical appearance, or any other personal characteristics.
- If the CV text is too sparse, unclear, or doesn't contain enough professional information to make a confident assessment, set matchPercentage to 0.
- Base the match percentage on how well the candidate's demonstrable skills and experience align with the stated job requirements — not on speculation.

---
Job Position: ${position.title}

Job Description:
${position.description}

Requirements:
${position.requirements}${qualPart}

---
Candidate CV Text:
${truncatedCv}

---
Return a JSON object with EXACTLY this structure and absolutely nothing else outside the JSON:
{
  "matchPercentage": <integer between 0 and 100>,
  "matchedSkills": [<array of up to 10 specific skills or technologies found in both the CV and the job requirements>],
  "screeningSummary": "<1–2 sentences describing how well the candidate's professional qualifications match the requirements, max 150 words>"
}`;
}

async function analyzeCV(cvText, position) {
    if (!process.env.ANTHROPIC_API_KEY) {
        console.error('[AIShortlist] ANTHROPIC_API_KEY is not configured. CV analysis skipped.');
        return null;
    }

    if (!cvText || cvText.trim().length < MIN_CV_TEXT_LENGTH) {
        console.log('[AIShortlist] CV text is too short or empty — skipping AI analysis to avoid inaccurate results.');
        return null;
    }

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    try {
        const message = await client.messages.create({
            model     : MODEL,
            max_tokens: 1024,
            messages  : [
                { role: 'user', content: buildScreeningPrompt(cvText, position) },
            ],
        });

        const rawText = message.content?.[0]?.text || '';

        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            console.error('[AIShortlist] No JSON object found in Claude response. Raw output (first 300 chars):', rawText.substring(0, 300));
            return null;
        }

        let result;
        try {
            result = JSON.parse(jsonMatch[0]);
        } catch (parseErr) {
            console.error('[AIShortlist] Failed to parse JSON from Claude response:', parseErr.message);
            return null;
        }

        if (
            typeof result.matchPercentage !== 'number' ||
            !Array.isArray(result.matchedSkills)       ||
            typeof result.screeningSummary !== 'string'
        ) {
            console.error('[AIShortlist] Claude response has unexpected structure:', JSON.stringify(result).substring(0, 300));
            return null;
        }

        return {
            matchPercentage : Math.min(100, Math.max(0, Math.round(result.matchPercentage))),
            matchedSkills   : result.matchedSkills.slice(0, 10).map(s => String(s).trim()).filter(Boolean),
            screeningSummary: result.screeningSummary.trim(),
        };
    } catch (err) {
        if (err.status) {
            console.error(`[AIShortlist] Claude API error ${err.status}:`, err.message);
        } else {
            console.error('[AIShortlist] Claude API call failed:', err.message);
        }
        return null;
    }
}

module.exports = { analyzeCV, SHORTLIST_THRESHOLD };
