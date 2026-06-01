import https from 'https';

const PROMPT = `You are an expert animal biologist and veterinarian. Carefully analyze this image.

IMPORTANT: If the image does NOT contain any animal, return ONLY this JSON and nothing else:
{"isAnimal": false}

If the image DOES contain an animal, return a comprehensive report as a single valid JSON object — no markdown, no code fences, just raw JSON.

Use this exact schema:
{
  "isAnimal": true,
  "animalName": "Common name",
  "scientificName": "Latin/scientific name",
  "breed": "Specific breed or subspecies (use 'Wild' if wild animal, 'Mixed' if unclear)",
  "confidence": 92,
  "breedCharacteristics": {
    "size": "Size category and typical measurements",
    "weight": "Typical weight range",
    "lifespan": "Average lifespan",
    "temperament": "Personality traits, comma-separated",
    "origin": "Geographic origin",
    "description": "2-3 sentence breed overview"
  },
  "trainingGuide": {
    "difficulty": "Easy",
    "duration": "15-20 minutes per session",
    "tips": ["tip1","tip2","tip3","tip4","tip5"],
    "commands": ["Sit","Stay","Come","Down","Heel"]
  },
  "growthAndFeeding": {
    "growthStages": ["Newborn: description","Juvenile: description","Adult: description"],
    "feedingPlan": {
      "type": "Diet type (e.g. Omnivore, Carnivore, Herbivore)",
      "frequency": "e.g. 2-3 times daily",
      "amount": "e.g. 2 cups of dry food"
    },
    "nutritionTips": ["tip1","tip2","tip3"]
  },
  "breedingInfo": {
    "matingAge": "Age at sexual maturity",
    "gestationPeriod": "Gestation or incubation period",
    "litterSize": "Average litter / clutch size",
    "breedingSeason": "Typical breeding season",
    "breedingTips": ["tip1","tip2","tip3"]
  },
  "diseases": [
    {"name":"Disease 1","symptoms":["s1","s2","s3"],"treatment":"Treatment details","prevention":"Prevention tips"},
    {"name":"Disease 2","symptoms":["s1","s2"],"treatment":"Treatment details","prevention":"Prevention tips"},
    {"name":"Disease 3","symptoms":["s1","s2"],"treatment":"Treatment details","prevention":"Prevention tips"}
  ],
  "funFacts": ["fact1","fact2","fact3","fact4","fact5"]
}`;

function parseMultipart(buffer, boundary) {
  const result      = {};
  const startLine   = Buffer.from('--' + boundary + '\r\n');
  const midBoundary = Buffer.from('\r\n--' + boundary);

  let pos = buffer.indexOf(startLine);
  if (pos === -1) return result;
  pos += startLine.length;

  while (pos < buffer.length) {
    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n'), pos);
    if (headerEnd === -1) break;

    const headers   = buffer.slice(pos, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBound = buffer.indexOf(midBoundary, bodyStart);
    const bodyEnd   = nextBound === -1 ? buffer.length : nextBound;
    const body      = buffer.slice(bodyStart, bodyEnd);

    const nameMatch = headers.match(/Content-Disposition:[^\r\n]*;\s*name="([^"]+)"/i);
    const fileMatch = headers.match(/Content-Disposition:[^\r\n]*;\s*filename="([^"]+)"/i);
    const ctMatch   = headers.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (fileMatch) {
        result[fieldName] = {
          filename:    fileMatch[1],
          contentType: ctMatch ? ctMatch[1].trim() : 'application/octet-stream',
          data:        body,
        };
      } else {
        result[fieldName] = body.toString('utf8');
      }
    }

    if (nextBound === -1) break;
    pos = nextBound + midBoundary.length;
    if (buffer[pos] === 0x2D && buffer[pos + 1] === 0x2D) break;
    pos += 2;
  }

  return result;
}

function callGemini(b64, mimeType, model) {
  const API_KEY = process.env.API_KEY;
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      contents: [{
        parts: [
          { text: PROMPT },
          { inline_data: { mime_type: mimeType, data: b64 } },
        ],
      }],
      generationConfig: {
        temperature:        0.35,
        maxOutputTokens:    4096,
        response_mime_type: 'application/json',
      },
    });

    const req = https.request(
      {
        hostname: 'generativelanguage.googleapis.com',
        path:     `/v1beta/models/${model}:generateContent?key=${API_KEY}`,
        method:   'POST',
        headers: {
          'Content-Type':   'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (res.statusCode !== 200) {
              reject(new Error(json.error?.message || `Gemini API error ${res.statusCode}`));
            } else {
              resolve(json.candidates?.[0]?.content?.parts?.[0]?.text || '');
            }
          } catch {
            reject(new Error('Failed to parse Gemini API response.'));
          }
        });
      }
    );

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function parseJSON(raw) {
  try { return JSON.parse(raw); } catch {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) { try { return JSON.parse(fenced[1].trim()); } catch {} }
  const braced = raw.match(/\{[\s\S]*\}/);
  if (braced)  { try { return JSON.parse(braced[0]);       } catch {} }
  throw new Error('Could not parse AI response. Please try again.');
}

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!process.env.API_KEY) {
    return res.status(500).json({ error: 'API_KEY not configured in environment variables.' });
  }

  const ct = req.headers['content-type'] || '';
  const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^\s;]+))/);
  const boundary = boundaryMatch ? (boundaryMatch[1] || boundaryMatch[2]) : null;

  if (!boundary) {
    return res.status(400).json({ error: 'Missing multipart boundary.' });
  }

  const chunks = [];
  let totalSize = 0;
  let tooLarge  = false;

  try {
    await new Promise((resolve, reject) => {
      req.on('data', chunk => {
        totalSize += chunk.length;
        if (totalSize > 11 * 1024 * 1024) {
          tooLarge = true;
          reject(new Error('TOO_LARGE'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', resolve);
      req.on('error', reject);
    });
  } catch (err) {
    if (tooLarge) {
      return res.status(413).json({ error: 'Request too large. Maximum image size is 10 MB.' });
    }
    return res.status(500).json({ error: 'Request error.' });
  }

  try {
    const buffer = Buffer.concat(chunks);
    const parts  = parseMultipart(buffer, boundary);

    if (!parts.image?.data) {
      return res.status(400).json({ error: 'No image file received.' });
    }

    const { data, contentType } = parts.image;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(contentType)) {
      return res.status(400).json({ error: 'Invalid image type. Use JPG, PNG, or WEBP.' });
    }

    const validModels = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];
    const model = validModels.includes(parts.model) ? parts.model : 'gemini-2.5-flash';

    const raw    = await callGemini(data.toString('base64'), contentType, model);
    const result = parseJSON(raw);

    const noAnimalNames = ['no animal', 'none', 'n/a', 'not an animal', 'no animal detected', 'unknown'];
    const name = (result.animalName || '').toLowerCase().trim();
    const isNoAnimal = result.isAnimal === false || !result.animalName || noAnimalNames.includes(name);
    if (isNoAnimal) return res.status(200).json({ isAnimal: false });

    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error.' });
  }
}
