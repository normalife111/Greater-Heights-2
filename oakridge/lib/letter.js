// Admission letter PDF
const path = require('path');
const PDFDocument = require('pdfkit');
const { db, getSetting } = require('../db');

const NAVY = '#14264b';
const GOLD = '#b8913a';
const naira = (n) => 'NGN ' + Number(n).toLocaleString('en-NG');

function admissionLetter(app, res) {
  const doc = new PDFDocument({ size: 'A4', margin: 56 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Admission-Letter-${app.app_no}.pdf"`);
  doc.pipe(res);

  const logo = path.join(__dirname, '..', 'public', 'img', 'logo.jpg');
  doc.image(logo, 56, 44, { width: 70 });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text('OAKRIDGE INTERNATIONAL ACADEMY', 140, 54);
  const contact = [getSetting('school_address', ''), getSetting('school_phone', ''), getSetting('school_email', '')].filter(Boolean).join('  ·  ');
  doc.fillColor(GOLD).font('Helvetica').fontSize(10)
    .text('Day & Boarding Secondary School  ·  Nigerian Curriculum & Cambridge IGCSE', 140, 80)
    .text(contact, 140, 94, { width: 400 });
  doc.moveTo(56, 130).lineTo(539, 130).lineWidth(2).strokeColor(GOLD).stroke();

  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  doc.fillColor('#222').font('Helvetica').fontSize(11);
  doc.text(`Ref: ${app.app_no}`, 56, 150);
  doc.text(today, 56, 150, { align: 'right' });
  doc.moveDown(2);
  doc.text(`${app.parent_name}`);
  doc.text(app.home_address);
  doc.moveDown(1.5);
  doc.text(`Dear ${app.parent_name},`);
  doc.moveDown();
  doc.font('Helvetica-Bold').fillColor(NAVY).fontSize(13)
    .text(`OFFER OF ADMISSION — ${app.class_applying.toUpperCase()}, ${app.academic_session} ACADEMIC SESSION`);
  doc.moveDown();
  doc.font('Helvetica').fillColor('#222').fontSize(11).text(
    `We are delighted to inform you that ${app.full_name} has been offered provisional admission into ` +
    `${app.class_applying} at Oakridge International Academy for the ${app.academic_session} academic session, ` +
    `following a successful review of the application and entrance assessment.`,
    { align: 'justify', lineGap: 3 });
  doc.moveDown();
  doc.text('To secure this offer, please complete the following within two (2) weeks of the date of this letter:', { lineGap: 3 });
  doc.moveDown(0.5);
  [
    'Pay the first term fees through the School Fees Portal or at the Bursary.',
    'Submit the original birth certificate, last term report card and two recent passport photographs.',
    'Complete the medical form and the parent–school agreement available from the Admissions Office.',
  ].forEach((t) => doc.text('•  ' + t, { indent: 12, lineGap: 3 }));
  doc.moveDown();

  const items = db.prepare('SELECT name, amount, boarding_only FROM fee_items ORDER BY sort, id').all();
  doc.font('Helvetica-Bold').fillColor(NAVY).text('Fee Schedule (per term)');
  doc.font('Helvetica').fillColor('#222');
  items.forEach((i) => {
    const y = doc.y + 4;
    doc.text(i.name + (i.boarding_only ? ' (boarders only)' : ''), 70, y);
    doc.text(naira(i.amount), 56, y, { align: 'right' });
  });
  doc.moveDown(1.5);
  doc.text(`Resumption details for ${getSetting('current_term', 'First Term')} will be communicated by email and on the school website.`,
    56, doc.y, { lineGap: 3 });
  doc.moveDown();
  doc.text('We look forward to welcoming your ward into the Oakridge family.', { lineGap: 3 });
  doc.moveDown(3);
  doc.text('______________________________');
  doc.font('Helvetica-Bold').text('Registrar');
  doc.font('Helvetica').text('For: Principal, Oakridge International Academy');

  doc.fontSize(8).fillColor('#888')
    .text(`This letter was generated electronically for application ${app.app_no}.`, 56, 780, { align: 'center', width: 483 });
  doc.end();
}

module.exports = { admissionLetter };
