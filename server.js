const express = require("express");
const app = express();

const PORT = process.env.PORT || 3000;
const SSO_REGISTER_URL =
  process.env.SSO_REGISTER_URL || "https://sso.garena.com/universal/register?locale=en";
const RAW_TARGET_URL = process.env.TARGET_URL || "";
const ENCODED_TARGET = String(process.env.ENCODED_TARGET || "false").toLowerCase() === "true";
const REQUEST_METHOD = (process.env.REQUEST_METHOD || "POST").toUpperCase();
const EMAIL_FIELD = process.env.EMAIL_FIELD || "email";
const EXTRA_HEADERS_JSON = process.env.EXTRA_HEADERS_JSON || "{}";
const EXTRA_BODY_JSON = process.env.EXTRA_BODY_JSON || "{}";
const COOKIE_HEADER = process.env.COOKIE_HEADER || "";

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS headers taaki aapki website se call ho sake
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

function parseJsonSafe(raw, fallback = {}) {
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? obj : fallback;
  } catch (_) {
    return fallback;
  }
}

function decodeBase64Chain(value, layers = 2) {
  let current = String(value || "").trim();
  for (let i = 0; i < layers; i++) {
    try {
      const next = Buffer.from(current, "base64").toString("utf8").trim();
      if (!next || next.includes("\ufffd")) break;
      current = next;
    } catch (_) {
      break;
    }
  }
  return current;
}

function resolveTargetUrl() {
  if (!RAW_TARGET_URL) return "";
  return ENCODED_TARGET ? decodeBase64Chain(RAW_TARGET_URL, 2) : RAW_TARGET_URL.trim();
}

app.get("/", (req, res) => {
  const targetUrl = resolveTargetUrl();
  res.json({
    status: "online",
    ssoRegisterPage: SSO_REGISTER_URL,
    targetConfigured: Boolean(targetUrl),
    method: REQUEST_METHOD,
    endpoint: "/send-email?email=example@gmail.com"
  });
});

app.get("/send-email", async (req, res) => {
  const email = String(req.query.email || "").trim().toLowerCase();
  const targetUrl = resolveTargetUrl();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      success: false,
      error: "Valid email required: /send-email?email=example@gmail.com"
    });
  }

  if (!targetUrl) {
    return res.status(400).json({
      success: false,
      ssoRegisterPage: SSO_REGISTER_URL,
      error:
        "TARGET_URL set nahi hai. Render Environment mein actual OTP endpoint URL (ya Base64 string with ENCODED_TARGET=true) daalein."
    });
  }

  const extraHeaders = parseJsonSafe(EXTRA_HEADERS_JSON, {});
  const extraBody = parseJsonSafe(EXTRA_BODY_JSON, {});

  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://sso.garena.com",
    "Referer": SSO_REGISTER_URL,
    "User-Agent":
      "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    ...extraHeaders
  };

  if (COOKIE_HEADER) {
    headers["Cookie"] = COOKIE_HEADER;
  }

  try {
    const options = {
      method: REQUEST_METHOD,
      headers
    };

    if (REQUEST_METHOD !== "GET" && REQUEST_METHOD !== "HEAD") {
      options.body = JSON.stringify({
        ...extraBody,
        [EMAIL_FIELD]: email
      });
    }

    const upstream = await fetch(targetUrl, options);
    const contentType = upstream.headers.get("content-type") || "";
    const text = await upstream.text();

    let data = text;
    if (contentType.includes("application/json")) {
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = text;
      }
    }

    console.log(`[OTP RELAY] email=${email} status=${upstream.status}`);

    return res.status(upstream.status).json({
      success: upstream.ok,
      upstreamStatus: upstream.status,
      email,
      data
    });
  } catch (err) {
    console.error("[OTP RELAY ERROR]", err.message);
    return res.status(502).json({
      success: false,
      error: "Upstream endpoint request failed",
      details: err.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`Garena SSO OTP backend running on port ${PORT}`);
});
