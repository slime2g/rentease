const TOKEN_PROPERTY = 'RENTEASE_WEBHOOK_TOKEN'
const MAX_SUBJECT_LENGTH = 180
const MAX_BODY_LENGTH = 8000

/**
 * Receives transactional reminder email requests from the Supabase Edge Function.
 * Deploy this project as a web app that executes as you and is accessible to anyone.
 * The shared token is kept in Script Properties, never in this source file.
 */
function doPost(event) {
  try {
    const payload = JSON.parse(event && event.postData && event.postData.contents || '{}')
    const expectedToken = PropertiesService.getScriptProperties().getProperty(TOKEN_PROPERTY) || ''
    const suppliedToken = String(payload.token || '')
    if (!expectedToken || !constantTimeEquals_(expectedToken, suppliedToken)) {
      return json_({ success: false, error: 'Unauthorized email request.' })
    }

    const to = String(payload.to || '').trim()
    const bcc = String(payload.bcc || '').trim()
    const subject = String(payload.subject || '').replace(/[\r\n]+/g, ' ').trim()
    const body = String(payload.text || '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254) {
      return json_({ success: false, error: 'The tenant email address is invalid.' })
    }
    if (bcc && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bcc) || bcc.length > 254)) {
      return json_({ success: false, error: 'The landlord copy email address is invalid.' })
    }
    if (!subject || subject.length > MAX_SUBJECT_LENGTH) {
      return json_({ success: false, error: 'The email subject is missing or too long.' })
    }
    if (!body || body.length > MAX_BODY_LENGTH) {
      return json_({ success: false, error: 'The email message is missing or too long.' })
    }
    if (MailApp.getRemainingDailyQuota() < 1) {
      return json_({ success: false, error: 'The Gmail daily email recipient quota has been reached.' })
    }

    const mail = {
      to: to,
      subject: subject,
      body: body,
      htmlBody: escapeHtml_(body).replace(/\n/g, '<br>'),
      name: 'RentEase',
    }
    if (bcc && bcc.toLowerCase() !== to.toLowerCase()) mail.bcc = bcc
    MailApp.sendEmail(mail)
    return json_({ success: true, reference: 'gmail-apps-script' })
  } catch (error) {
    return json_({ success: false, error: error && error.message ? error.message : 'Gmail could not send this email.' })
  }
}

// Run once from the Apps Script editor to authorize sending mail from your Gmail.
function authorizeRentEaseMailer() {
  return MailApp.getRemainingDailyQuota()
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON)
}

function escapeHtml_(value) {
  return value.replace(/[&<>"']/g, function (character) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
  })
}

function constantTimeEquals_(left, right) {
  if (left.length !== right.length) return false
  let mismatch = 0
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return mismatch === 0
}
