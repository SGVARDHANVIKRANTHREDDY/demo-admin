import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getUserRecordById, stripUserSecrets } from './auth';
import {
  buildCertificatesZipBuffer,
  bulkGenerateCertificates,
  createCertificateTemplate,
  getCertificateById,
  getPublicCertificateVerification,
  listCertificatesForUser,
  renderCertificatePdfById,
  revokeCertificateById,
  sendCertificatesByIds,
  updateCertificateTemplate,
} from './certificates';
import { getDb, resetDbHandleForTests } from './db';
import {
  createEventRecord,
  createEventTask,
  listEventRegistrations,
  markAttendanceBulk,
  registerStudentForEvent,
  transitionEventLifecycle,
  updateEventTask,
} from './events';
import { extractPptxSlideBackground } from './pptx-template-parser';
import { buildZipArchive } from './zip-builder';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'buildx-events-certs-test-'));
process.env.BUILDX_DB_PATH = path.join(tempRoot, 'test-buildx.sqlite');
process.env.BUILDX_DATA_DIR = tempRoot;

test.before(() => {
  resetDbHandleForTests();
  getDb();
});

test.after(() => {
  resetDbHandleForTests();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

test('Event creation RBAC, publication, student registration guards, attendance & task workflow', async () => {
  const superAdmin = stripUserSecrets(getUserRecordById('usr-super-1')!);
  const adminUser = stripUserSecrets(getUserRecordById('usr-adm-1')!);
  const itStudent = stripUserSecrets(getUserRecordById('usr-stu-1')!); // IT dept
  const civilStudent = stripUserSecrets(getUserRecordById('usr-stu-2')!); // CIVIL dept

  // Non-super-admin cannot create an event
  await assert.rejects(
    () =>
      createEventRecord(
        {
          name: 'Unauthorized Event',
          description: 'Blocked',
          category: 'Technical Events',
          eventType: 'College-Level',
          eligibilityMode: 'all',
          eventDate: '2026-12-28',
          startTime: '10:00',
          endTime: '12:00',
          venue: 'Main Hall',
          registrationOpenDate: '2026-12-01',
          registrationCloseDate: '2026-12-27',
          maxCapacity: 50,
          organizerName: 'Ananya',
          organizerEmail: 'ananya@buildx.edu',
          contactInfo: '1234',
        },
        adminUser,
      ),
    /Only authorized Super Admins/,
  );

  // Create draft department-scoped IT event (cap = 1 for capacity guard test)
  const draftEvent = await createEventRecord(
    {
      name: 'IT Systems Summit 2026',
      description: 'Deep dive into distributed systems.',
      category: 'Technical Events',
      eventType: 'Branch-Level',
      departmentCode: 'IT',
      eligibleDepartments: ['IT'],
      eligibilityMode: 'departments',
      eventDate: '2026-12-28',
      startTime: '09:30',
      endTime: '16:30',
      venue: 'IT Auditorium',
      registrationOpenDate: '2026-01-01',
      registrationCloseDate: '2027-12-31',
      maxCapacity: 1,
      organizerName: superAdmin.name,
      organizerEmail: superAdmin.email,
      contactInfo: 'ext-4400',
      assignedAdminIds: [adminUser.id],
      certificateEligibilityRule: 'present_only',
    },
    superAdmin,
  );
  assert.equal(draftEvent.status, 'Draft');

  // Registration blocked while still Draft
  await assert.rejects(
    () =>
      registerStudentForEvent({
        eventId: draftEvent.id,
        studentName: itStudent.name,
        studentEmail: itStudent.email,
        studentRollNumber: itStudent.studentId!,
        departmentCode: itStudent.departmentCode!,
        actor: itStudent,
      }),
    /unavailable/,
  );

  // Super Admin publishes event
  const pubRes = await transitionEventLifecycle(draftEvent.id, 'publish', superAdmin);
  assert.equal(pubRes.event.status, 'Published');

  // Ineligible CIVIL student blocked for IT branch event
  await assert.rejects(
    () =>
      registerStudentForEvent({
        eventId: draftEvent.id,
        studentName: civilStudent.name,
        studentEmail: civilStudent.email,
        studentRollNumber: civilStudent.studentId!,
        departmentCode: civilStudent.departmentCode!,
        actor: civilStudent,
      }),
    /not eligible/,
  );

  // Eligible IT student registers successfully
  const reg = await registerStudentForEvent({
    eventId: draftEvent.id,
    studentName: itStudent.name,
    studentEmail: itStudent.email,
    studentRollNumber: itStudent.studentId!,
    departmentCode: itStudent.departmentCode!,
    actor: itStudent,
  });
  assert.match(reg.registrationRef, /^BX-REG-\d+/);
  assert.equal(reg.status, 'Confirmed');

  // Duplicate registration prevented
  await assert.rejects(
    () =>
      registerStudentForEvent({
        eventId: draftEvent.id,
        studentName: itStudent.name,
        studentEmail: itStudent.email,
        studentRollNumber: itStudent.studentId!,
        departmentCode: itStudent.departmentCode!,
        actor: itStudent,
      }),
    /Duplicate registration blocked/,
  );

  // Max capacity enforced for another IT student
  await assert.rejects(
    () =>
      registerStudentForEvent({
        eventId: draftEvent.id,
        studentName: 'Extra IT Student',
        studentEmail: 'extra.it@buildx.edu',
        studentRollNumber: '24IT088',
        departmentCode: 'IT',
        actor: adminUser,
        adminBypassWindow: true,
      }),
    /capacity/i,
  );

  // Registration does NOT auto-mark Present; attendance requires explicit check-in
  const regsBefore = listEventRegistrations(draftEvent.id, adminUser);
  assert.equal(regsBefore[0].attendanceStatus, 'Unmarked');

  // Mark Present via QR check-in token
  const attRes = await markAttendanceBulk(
    draftEvent.id,
    { qrToken: reg.qrCheckInToken },
    adminUser,
  );
  assert.equal(attRes.updatedCount, 1);
  assert.equal(attRes.registrations[0].attendanceStatus, 'Present');

  // Task assignment & RBAC update
  const task = await createEventTask(
    draftEvent.id,
    {
      title: 'Verify Stage Audio',
      description: 'Test microphones and projector',
      assignedAdminId: adminUser.id,
      priority: 'High',
      startDate: '2026-12-01',
      dueDate: '2026-12-27',
    },
    superAdmin,
  );
  assert.equal(task.status, 'Assigned');

  // Assigned admin updates progress to Completed; cannot reassign
  await assert.rejects(
    () =>
      updateEventTask(
        draftEvent.id,
        task.id,
        { assignedAdminId: 'usr-adm-3' },
        adminUser,
      ),
    /Only Super Admin/,
  );
  const completedTask = await updateEventTask(
    draftEvent.id,
    task.id,
    { status: 'Completed', completionNotes: 'Mic check done.' },
    adminUser,
  );
  assert.equal(completedTask.status, 'Completed');
});

test('Certificate template creation, bulk PDF/ZIP generation, duplicate guard, email dispatch & revocation', async () => {
  const superAdmin = stripUserSecrets(getUserRecordById('usr-super-1')!);
  const student = stripUserSecrets(getUserRecordById('usr-stu-1')!);

  const tpl = await createCertificateTemplate(
    {
      name: 'Test Excellence Certificate',
      description: 'Automated test template',
      elements: [
        {
          id: 'e1',
          type: 'placeholder',
          label: 'Name',
          content: '{{student_name}} - {{roll_number}}',
          xPercent: 10,
          yPercent: 40,
          widthPercent: 80,
          heightPercent: 10,
          fontFamily: 'Times',
          fontSize: 24,
          fontWeight: 'bold',
          color: '#1a73e8',
          align: 'center',
        },
        {
          id: 'e2',
          type: 'qr',
          label: 'QR',
          content: '{{certificate_id}}',
          xPercent: 78,
          yPercent: 72,
          widthPercent: 14,
          heightPercent: 18,
          fontFamily: 'Helvetica',
          fontSize: 10,
          fontWeight: 'normal',
          color: '#0f172a',
          align: 'center',
        },
      ],
    },
    superAdmin,
  );

  // Generate from spreadsheet import
  const genRes = await bulkGenerateCertificates(
    {
      eventName: 'AI Excellence Showcase',
      eventDate: '2026-12-10',
      templateId: tpl.id,
      category: 'Winner Certificate',
      source: 'spreadsheet_import',
      importedRecords: [
        {
          rowNumber: 2,
          name: student.name,
          email: student.email,
          phone: '9999999999',
          rollNumber: student.studentId ?? '24CSE001',
          department: 'CSE',
          customFields: {},
        },
      ],
    },
    superAdmin,
  );
  assert.equal(genRes.issued.length, 1);
  const cert = genRes.issued[0];
  assert.match(cert.certificateCode, /^BX-CERT-/);

  // Duplicate certificate blocked when regenerate = false
  const dupRes = await bulkGenerateCertificates(
    {
      eventName: 'AI Excellence Showcase',
      eventDate: '2026-12-10',
      templateId: tpl.id,
      category: 'Winner Certificate',
      source: 'spreadsheet_import',
      importedRecords: [
        {
          rowNumber: 2,
          name: student.name,
          email: student.email,
          phone: '9999999999',
          rollNumber: student.studentId ?? '24CSE001',
          department: 'CSE',
          customFields: {},
        },
      ],
      regenerate: false,
    },
    superAdmin,
  );
  assert.equal(dupRes.issued.length, 0);
  assert.equal(dupRes.skippedDuplicates.length, 1);

  // Render real PDF binary header & ZIP archive
  const pdfOut = await renderCertificatePdfById(cert.id);
  assert.ok(pdfOut);
  assert.equal(pdfOut.buffer.subarray(0, 8).toString('ascii'), '%PDF-1.4');

  const zipOut = await buildCertificatesZipBuffer([cert.id], superAdmin);
  assert.equal(zipOut.fileCount, 1);
  assert.equal(zipOut.zipBuffer.readUInt32LE(0), 0x04034b50); // ZIP PK\x03\x04

  // Student sees own certificate via student-scoped list
  const studentCerts = listCertificatesForUser(student);
  assert.ok(studentCerts.some((c) => c.id === cert.id));

  // Dispatch via email (no SMTP_USER/PASS in test env -> accurately recorded as Queued, never falsely Delivered)
  const sendRes = await sendCertificatesByIds([cert.id], superAdmin);
  assert.equal(sendRes.updatedCount, 1);
  assert.match(sendRes.deliveryNote, /Queued/i);

  // Public verification omits personal email / phone / roll number
  const pubBefore = getPublicCertificateVerification(cert.certificateCode);
  assert.ok(pubBefore);
  assert.equal(pubBefore.validityStatus, 'Valid');
  assert.equal('recipientEmail' in pubBefore, false);
  assert.equal('rollNumber' in pubBefore, false);

  // Revoke requires reason and flips public verification to Revoked
  await assert.rejects(() => revokeCertificateById(cert.id, '', superAdmin), /reason/i);
  const revoked = await revokeCertificateById(cert.id, 'Audit correction', superAdmin);
  assert.equal(revoked.validityStatus, 'Revoked');

  const pubAfter = getPublicCertificateVerification(cert.certificateCode);
  assert.equal(pubAfter?.validityStatus, 'Revoked');
  assert.equal(pubAfter?.revocationReason, 'Audit correction');

  // Certificate snapshot preserves historical template layout even if template changes later
  await updateCertificateTemplate(
    tpl.id,
    {
      name: 'Mutated Template Layout',
      elements: [
        {
          ...tpl.elements[0]!,
          content: '{{student_name}} MUTATED',
          letterSpacing: 3,
        },
      ],
    },
    superAdmin,
  );
  const historical = getCertificateById(cert.id);
  assert.ok(historical?.templateSnapshotJson);
  const rerenderedPdf = await renderCertificatePdfById(cert.id);
  assert.equal(rerenderedPdf?.buffer.subarray(0, 8).toString('ascii'), '%PDF-1.4');

  // Minimal PPTX OOXML parser validates ZIP structure & extracts text / notes safely
  const syntheticPptx = buildZipArchive([
    {
      fileName: 'ppt/presentation.xml',
      data: Buffer.from('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'),
    },
    {
      fileName: 'ppt/slides/slide1.xml',
      data: Buffer.from('<p:sld><p:bg><a:srgbClr val="1E40AF"/></p:bg><a:t>BuildX Summit</a:t></p:sld>'),
    },
    {
      fileName: 'ppt/slides/_rels/slide1.xml.rels',
      data: Buffer.from('<Relationships/>'),
    },
  ]);
  const pptxRes = await extractPptxSlideBackground(syntheticPptx, 'summit-cert.pptx');
  assert.equal(pptxRes.backgroundColor, '#1E40AF');
  assert.ok(pptxRes.detectedTextRuns.includes('BuildX Summit'));
});
