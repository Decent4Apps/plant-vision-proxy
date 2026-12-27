import { authorizePaidRequest, readPaidJson } from "../../../lib/paid-security.mjs";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const OPENAI_MODEL = "gpt-4o-mini";
const GEMINI_MODEL = "gemini-1.5-flash";

function tryJson(s) { try { return JSON.parse(s); } catch { return null; } }
function guessMime(url) {
  const inline = /^data:(image\/(?:png|jpeg|webp|gif))\s*[;,]/i.exec(url);
  if (inline) return inline[1].toLowerCase();
  if (!/^https?:\/\//i.test(url)) return "image/jpeg";
  const u = url.split(/[?#]/, 1)[0].toLowerCase();
  if (u.endsWith(".png")) return "image/png";
  if (u.endsWith(".webp")) return "image/webp";
  if (u.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

export async function POST(req) {
  const denied = await authorizePaidRequest(req); if (denied) return denied;
  try {
    const body = await readPaidJson(req, 8_000_000);
    const { image, question, detail = "auto", expectJson = true, secret } = body || {};

    if (!image) return NextResponse.json({ error: "Missing 'image' (data URL or https URL)" }, { status: 400 });
    if (process.env.PROXY_SECRET && secret !== process.env.PROXY_SECRET) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Inline image data must have a usable Base64 payload and a supported type.
    if (typeof image !== "string" || !image.trim() ||
        (/^data:/i.test(image) && !/^data:image\/(?:png|jpeg|webp|gif)(?:;[^;,]+)*;base64,[A-Za-z0-9+/]+={0,2}$/i.test(image))) {
      return NextResponse.json({ error: "Invalid or unsupported image data URL" }, { status: 400 });
    }

    const prompt =
      question ||
      "Identify the plant in the image. Return concise JSON with keys: scientificName, commonName, description (one sentence). State uncertainty if unsure.";

    // ---- Primary: OpenAI (dynamic import to avoid build issues) ----
    try {
      const OpenAI = (await import("openai")).default;
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const content = [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: image, detail } }
      ];

      const r = await openai.chat.completions.create({
        model: OPENAI_MODEL,
        messages: [{ role: "user", content }],
        temperature: 0.2,
        max_tokens: 1024,
        ...(expectJson ? { response_format: { type: "json_object" } } : {})
      });

      const text = r?.choices?.[0]?.message?.content?.trim() || "";
      return NextResponse.json({ provider: "openai", model: OPENAI_MODEL, text, data: tryJson(text) });
    } catch (e) {
      console.warn("OpenAI failed, using Gemini fallback:", e?.message || e);
    }

    // ---- Fallback: Gemini (dynamic import) ----
    try {
      const { GoogleGenerativeAI } = await import("@google/generative-ai");
      const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY || "");
      const model = genAI.getGenerativeModel({ model: GEMINI_MODEL, generationConfig: { maxOutputTokens: 1024 } });

      const parts = [{ text: prompt }];
      parts.push(
        /^https?:\/\//i.test(image)
          ? { fileData: { mimeType: guessMime(image), fileUri: image } }
          : { inlineData: { mimeType: guessMime(image), data: image.split(",").pop() || image } }
      );

      const res = await model.generateContent({ contents: [{ role: "user", parts }] });
      const text = res?.response?.text?.() || "";
      return NextResponse.json({ provider: "gemini", model: GEMINI_MODEL, text, data: tryJson(text) });
    } catch (e2) {
      console.error("Gemini failed:", e2?.message || e2);
      return NextResponse.json({ error: "Both providers failed" }, { status: 502 });
    }
  } catch (e) {
    return NextResponse.json({ error: e?.message || "Server error" }, { status: 500 });
  }
}
