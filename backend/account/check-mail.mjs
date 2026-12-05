import nodemailer from "nodemailer";

const missing = ["SMTP_HOST", "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD"].filter(key => !process.env[key]?.trim());
if (missing.length) {
  console.error("Email sender configuration is incomplete:", missing.join(", "));
  process.exitCode = 2;
} else {
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465,
    requireTLS: port !== 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000 });
  try { await transport.verify(); console.log("SMTP connection and authentication verified. No email was sent."); }
  catch (error) { console.error("SMTP verification failed:", error.code || error.name); process.exitCode = 1; }
  finally { transport.close(); }
}
