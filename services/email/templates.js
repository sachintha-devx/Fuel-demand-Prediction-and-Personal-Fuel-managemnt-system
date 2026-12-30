function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout({ title, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f7fb;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
          <tr>
            <td style="background:#1d4ed8;padding:22px 24px;">
              <div style="font-family:Arial,Helvetica,sans-serif;color:#dbeafe;font-size:12px;letter-spacing:0.08em;">FUELNET NEGOMBO</div>
              <div style="font-family:Arial,Helvetica,sans-serif;color:#ffffff;font-size:22px;font-weight:700;margin-top:6px;">${escapeHtml(title)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:15px;line-height:1.6;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 22px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#64748b;line-height:1.5;">
              ${footerNote || 'Fuel Demand Prediction &amp; Personal Fuel Management System for Negombo Town.'}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function otpEmail({ name, otp }) {
  const safeName = escapeHtml(name || 'there');
  const safeOtp = escapeHtml(otp);
  const subject = 'Your FuelNet Negombo verification code';
  const text = [
    `Hello ${name || 'there'},`,
    '',
    `Your FuelNet Negombo verification code is ${otp}.`,
    'It expires in 5 minutes.',
    'If you did not create an account, ignore this email.',
    '',
    'Fuel Demand Prediction System — Negombo Town',
  ].join('\n');
  const html = layout({
    title: 'Verify your email',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello ${safeName},</p>
      <p style="margin:0 0 16px;">Use this code to finish creating your FuelNet Negombo account.</p>
      <div style="margin:0 0 16px;padding:16px;border:1px solid #bfdbfe;border-radius:10px;background:#eff6ff;text-align:center;">
        <div style="font-size:13px;color:#1e40af;margin-bottom:6px;">Verification code</div>
        <div style="font-size:32px;letter-spacing:8px;font-weight:700;color:#1d4ed8;">${safeOtp}</div>
      </div>
      <p style="margin:0 0 8px;">This code expires in <strong>5 minutes</strong>.</p>
      <p style="margin:0;">If you did not request an account, you can ignore this message. FuelNet staff will never ask you to share this code.</p>
    `,
    footerNote: 'This security email was sent because a registration was started for this address.',
  });
  return { subject, html, text };
}

function welcomeEmail({ name }) {
  const safeName = escapeHtml(name || 'there');
  const subject = 'Welcome to FuelNet Negombo';
  const text = `Hello ${name || 'there'},\n\nYour email address is verified and your FuelNet Negombo account is ready.\nYou can now log in to plan fuel visits in Negombo.\n`;
  const html = layout({
    title: 'Welcome to FuelNet',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello ${safeName},</p>
      <p style="margin:0 0 12px;">Your email address is verified and your account is ready.</p>
      <p style="margin:0;">Log in to view demand predictions, station recommendations, and fuel calculations for Negombo Town.</p>
    `,
  });
  return { subject, html, text };
}

function emailChangeOtp({ name, otp }) {
  const safeName = escapeHtml(name || 'there');
  const safeOtp = escapeHtml(otp);
  const subject = 'Confirm your new FuelNet email address';
  const text = [
    `Hello ${name || 'there'},`,
    '',
    `Your code to confirm a new FuelNet email address is ${otp}.`,
    'It expires in 5 minutes.',
    'If you did not request this change, ignore this email and contact your system administrator.',
  ].join('\n');
  const html = layout({
    title: 'Confirm your new email',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello ${safeName},</p>
      <p style="margin:0 0 16px;">Enter this code to confirm the new email address for your FuelNet account.</p>
      <div style="margin:0 0 16px;padding:16px;border:1px solid #bfdbfe;border-radius:10px;background:#eff6ff;text-align:center;">
        <div style="font-size:32px;letter-spacing:8px;font-weight:700;color:#1d4ed8;">${safeOtp}</div>
      </div>
      <p style="margin:0;">This code expires in 5 minutes. If you did not request this change, contact your system administrator.</p>
    `,
    footerNote: 'This security email was sent because an email change was requested.',
  });
  return { subject, html, text };
}

function securityEmail({ name, eventText, occurredAt, subject }) {
  const safeName = escapeHtml(name || 'there');
  const safeEvent = escapeHtml(eventText);
  const safeWhen = escapeHtml(occurredAt);
  const emailSubject = subject || 'FuelNet Negombo security notice';
  const text = `Hello ${name || 'there'},\n\n${eventText}\nTime: ${occurredAt}\n\nIf you did not do this, contact your system administrator.\n`;
  const html = layout({
    title: emailSubject,
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello ${safeName},</p>
      <p style="margin:0 0 12px;">${safeEvent}</p>
      <p style="margin:0 0 12px;">Time: ${safeWhen}</p>
      <p style="margin:0;">If you did not do this, contact your system administrator. Optional fuel alerts cannot turn off security notices.</p>
    `,
    footerNote: 'Security notices are sent for important account changes.',
  });
  return { subject: emailSubject, html, text };
}

function predictionEmail({ name, generatedAt, day, time, stations, recommendation, limitations }) {
  const safeName = escapeHtml(name || 'there');
  const rows = stations.map((station) => `
    <tr>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(station.stationName)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(station.location)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(station.predictedDemand)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(station.queueText)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(station.waitText)}</td>
    </tr>
  `).join('');
  const subject = `Fuel demand prediction for ${day} ${String(time).slice(0, 5)}`;
  const textLines = [
    `Hello ${name || 'there'},`,
    `Prediction generated: ${generatedAt}`,
    `Day: ${day}`,
    `Time: ${time}`,
    '',
    ...stations.map((station) =>
      `${station.stationName} (${station.location}) — predicted ${station.predictedDemand}; recorded demand ${station.currentDemandLevel}; queue ${station.queueText}; wait ${station.waitText}; fuel status ${station.fuelStatus}.`
    ),
    '',
    recommendation,
    limitations,
  ];
  const html = layout({
    title: 'Fuel demand prediction',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello ${safeName},</p>
      <p style="margin:0 0 4px;"><strong>Generated:</strong> ${escapeHtml(generatedAt)}</p>
      <p style="margin:0 0 16px;"><strong>Requested schedule:</strong> ${escapeHtml(day)} at ${escapeHtml(String(time).slice(0, 5))}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;">
        <tr style="background:#eff6ff;color:#1e3a8a;">
          <th align="left" style="padding:8px;">Station</th>
          <th align="left" style="padding:8px;">Location</th>
          <th align="left" style="padding:8px;">Predicted</th>
          <th align="left" style="padding:8px;">Queue</th>
          <th align="left" style="padding:8px;">Wait</th>
        </tr>
        ${rows}
      </table>
      <p style="margin:16px 0 8px;"><strong>Recommendation</strong><br>${escapeHtml(recommendation)}</p>
      <p style="margin:0;color:#475569;">${escapeHtml(limitations)}</p>
    `,
  });
  return { subject, html, text: textLines.join('\n') };
}

function alertEmail({ title, name, details, actionUrl, actionLabel }) {
  const safeName = escapeHtml(name || 'there');
  const blocks = details.map((item) => `<p style="margin:0 0 8px;"><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.value)}</p>`).join('');
  const action = actionUrl
    ? `<p style="margin:16px 0 0;"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;">${escapeHtml(actionLabel || 'Open FuelNet Negombo')}</a></p>`
    : '';
  const subject = title;
  const text = [`Hello ${name || 'there'},`, title, ...details.map((item) => `${item.label}: ${item.value}`), actionUrl || ''].filter(Boolean).join('\n');
  const html = layout({
    title,
    bodyHtml: `<p style="margin:0 0 12px;">Hello ${safeName},</p>${blocks}${action}`,
    footerNote: 'You received this because the matching notification is enabled on your FuelNet account. Security emails are separate from these alerts.',
  });
  return { subject, html, text };
}

module.exports = {
  escapeHtml,
  otpEmail,
  emailChangeOtp,
  welcomeEmail,
  securityEmail,
  predictionEmail,
  alertEmail,
};
