import nodemailer from "nodemailer";

const user = (process.env.GMAIL_USER || "").trim();
const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");

if (Boolean(user) !== Boolean(pass))
  throw new Error("Set both GMAIL_USER and GMAIL_APP_PASSWORD to send email.");

export const emailConfigured = Boolean(user && pass);
const transporter = emailConfigured
  ? nodemailer.createTransport({ service: "gmail", auth: { user, pass } })
  : null;

export function sendEmail(message: {
  to: string;
  subject: string;
  text: string;
}) {
  if (!transporter) throw new Error("Gmail email delivery is not configured.");
  return transporter.sendMail({
    ...message,
    from: process.env.MAIL_FROM?.trim() || `Kara Krus <${user}>`,
  });
}
