function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

function formatThaiFullDate(ts) {
  const date = ts ? new Date(ts) : new Date();
  return date.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

function formatThaiDateTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getQualityText(avg, minScore = 1, maxScore = 5) {
  const scoreRange = maxScore - minScore;
  const normalizedScore = scoreRange > 0 ? (avg - minScore) / scoreRange : 1;
  if (normalizedScore >= 0.875) return 'ดีมาก (Excellent)';
  if (normalizedScore >= 0.625) return 'ดี (Good)';
  if (normalizedScore >= 0.375) return 'ปานกลาง (Fair)';
  return 'ควรปรับปรุง (Needs Improvement)';
}

function buildPrintableStyles() {
  return `
    <style>
      @page {
        size: A4 portrait;
        margin: 18mm 18mm 18mm 18mm;
      }
      body {
        font-family: 'Sarabun', 'TH Sarabun New', 'Prompt', sans-serif;
        color: #1e293b;
        line-height: 1.55;
        font-size: 14pt;
        margin: 0;
        padding: 0;
      }
      .doc-container {
        max-width: 780px;
        margin: 0 auto;
        padding: 12px;
      }
      .doc-header {
        text-align: center;
        border-bottom: 2px solid #1e3a8a;
        padding-bottom: 14px;
        margin-bottom: 18px;
      }
      .doc-title {
        font-size: 20pt;
        font-weight: 700;
        color: #0f172a;
        margin: 0 0 4px 0;
      }
      .doc-subtitle {
        font-size: 14pt;
        color: #475569;
        margin: 0;
      }
      .meta-box {
        background-color: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 12px 16px;
        margin-bottom: 18px;
        font-size: 13.5pt;
      }
      .meta-table {
        width: 100%;
        border-collapse: collapse;
      }
      .meta-table td {
        padding: 3px 6px;
        vertical-align: top;
      }
      .kpi-grid {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 18px;
      }
      .kpi-grid td {
        width: 25%;
        border: 1px solid #cbd5e1;
        padding: 10px 8px;
        text-align: center;
        background: #ffffff;
      }
      .kpi-label {
        font-size: 12pt;
        color: #64748b;
        display: block;
      }
      .kpi-val {
        font-size: 17pt;
        font-weight: 700;
        color: #1d4ed8;
      }
      .section-heading {
        font-size: 15.5pt;
        font-weight: 700;
        color: #0f172a;
        margin: 18px 0 8px 0;
        border-left: 4px solid #2563eb;
        padding-left: 10px;
      }
      table.data-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 16px;
        font-size: 13.5pt;
      }
      table.data-table th {
        background-color: #1e3a8a;
        color: #ffffff;
        font-weight: 700;
        padding: 8px 10px;
        border: 1px solid #1e3a8a;
        text-align: left;
      }
      table.data-table td {
        padding: 7px 10px;
        border: 1px solid #cbd5e1;
        vertical-align: top;
      }
      table.data-table tr:nth-child(even) td {
        background-color: #f8fafc;
      }
      .text-center { text-align: center !important; }
      .text-right { text-align: right !important; }
      .comment-box {
        border: 1px solid #cbd5e1;
        background: #f8fafc;
        padding: 10px 14px;
        border-radius: 6px;
        margin-top: 8px;
        font-size: 13.5pt;
      }
      .sign-table {
        width: 100%;
        margin-top: 38px;
        border-collapse: collapse;
        page-break-inside: avoid;
      }
      .sign-table td {
        width: 50%;
        text-align: center;
        vertical-align: top;
        padding: 10px;
        font-size: 13.5pt;
      }
      .sign-line {
        margin-top: 42px;
      }
      @media print {
        .no-print { display: none !important; }
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }
    </style>
  `;
}

// 1. สร้างเอกสารรายงานสรุปผลการประเมินภาพรวม (Overall Report)
export function buildOverallReportHtml({ evaluations, generatedBy, reportTitle, minScore = 1, maxScore = 5 }) {
  const title = reportTitle || 'รายงานสรุปผลการประเมินความพึงพอใจและประสิทธิภาพการดำเนินงาน';
  const totalSubs = evaluations.length;
  const sumAvg = totalSubs > 0 ? evaluations.reduce((s, e) => s + (e.averageScore || 0), 0) : 0;
  const overallAvg = totalSubs > 0 ? (sumAvg / totalSubs) : 0;
  const uniqueUsers = new Set(evaluations.map(e => e.evaluatorName)).size;

  const topicMap = Object.create(null);
  evaluations.forEach(ev => {
    (ev.items || []).forEach(it => {
      if (!topicMap[it.topicLabel]) {
        topicMap[it.topicLabel] = { label: it.topicLabel, count: 0, totalScore: 0 };
      }
      topicMap[it.topicLabel].count += 1;
      topicMap[it.topicLabel].totalScore += it.score;
    });
  });

  const topicRows = Object.values(topicMap)
    .map(t => ({ ...t, avg: t.totalScore / t.count }))
    .sort((a, b) => b.avg - a.avg);

  const topicTableRowsHtml = topicRows.length > 0
    ? topicRows.map((t, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(t.label)}</td>
          <td class="text-center">${t.count}</td>
          <td class="text-center"><strong>${t.avg.toFixed(2)}</strong></td>
          <td>${escapeHtml(getQualityText(t.avg, minScore, maxScore))}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="5" class="text-center">ยังไม่มีข้อมูลการประเมินในรอบปัจจุบัน</td></tr>';

  const recentEvaluationsHtml = evaluations.length > 0
    ? evaluations.slice(0, 30).map((ev, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(formatThaiDateTime(ev.createdAt))}</td>
          <td>${escapeHtml(ev.evaluatorName)}<br><small style="color:#64748b;">${escapeHtml(ev.department)}</small></td>
          <td class="text-center">${ev.topicCount} หัวข้อ</td>
          <td class="text-center"><strong>${Number(ev.averageScore || 0).toFixed(2)}</strong></td>
          <td>${escapeHtml(ev.comment || '-')}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="6" class="text-center">ไม่มีรายการบันทึก</td></tr>';

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
  ${buildPrintableStyles()}
</head>
<body>
  <div class="doc-container">
    <div class="doc-header">
      <h1 class="doc-title">${escapeHtml(title)}</h1>
      <p class="doc-subtitle">ระบบประเมินผลและบันทึกประวัติการใช้งาน (Evaluation & Audit Log System)</p>
    </div>

    <div class="meta-box">
      <table class="meta-table">
        <tr>
          <td style="width: 55%;"><strong>ผู้จัดทำรายงาน:</strong> ${escapeHtml(generatedBy.fullName)}</td>
          <td style="width: 45%;"><strong>วันที่ออกเอกสาร:</strong> ${escapeHtml(formatThaiFullDate())}</td>
        </tr>
        <tr>
          <td><strong>ตำแหน่ง / แผนก:</strong> ${escapeHtml(generatedBy.department)}</td>
          <td><strong>ระดับผลการประเมินรวม:</strong> ${escapeHtml(totalSubs > 0 ? getQualityText(overallAvg, minScore, maxScore) : '-')}</td>
        </tr>
      </table>
    </div>

    <div class="section-heading">1. สรุปตัวชี้วัดภาพรวม (Executive Summary)</div>
    <table class="kpi-grid">
      <tr>
        <td>
          <span class="kpi-label">จำนวนครั้งที่ประเมิน</span>
          <span class="kpi-val">${totalSubs}</span>
        </td>
        <td>
          <span class="kpi-label">จำนวนผู้เข้าร่วมประเมิน</span>
          <span class="kpi-val">${uniqueUsers}</span>
        </td>
        <td>
          <span class="kpi-label">จำนวนหัวข้อที่ประเมิน</span>
          <span class="kpi-val">${topicRows.length}</span>
        </td>
        <td>
          <span class="kpi-label">คะแนนเฉลี่ยรวม (เต็ม ${maxScore})</span>
          <span class="kpi-val">${overallAvg.toFixed(2)}</span>
        </td>
      </tr>
    </table>

    <div class="section-heading">2. ตารางสรุปคะแนนเฉลี่ยแยกตามหัวข้อการประเมิน</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 8%;" class="text-center">ลำดับ</th>
          <th style="width: 44%;">หัวข้อการประเมิน</th>
          <th style="width: 14%;" class="text-center">จำนวนครั้ง</th>
          <th style="width: 14%;" class="text-center">คะแนนเฉลี่ย</th>
          <th style="width: 20%;">ระดับคุณภาพ</th>
        </tr>
      </thead>
      <tbody>
        ${topicTableRowsHtml}
      </tbody>
    </table>

    <div class="section-heading">3. รายละเอียดการประเมินและข้อเสนอแนะเพิ่มเติม</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 7%;" class="text-center">ที่</th>
          <th style="width: 18%;">วัน-เวลา</th>
          <th style="width: 24%;">ผู้ประเมิน / แผนก</th>
          <th style="width: 12%;" class="text-center">จำนวน</th>
          <th style="width: 11%;" class="text-center">เฉลี่ย</th>
          <th style="width: 28%;">ข้อเสนอแนะ</th>
        </tr>
      </thead>
      <tbody>
        ${recentEvaluationsHtml}
      </tbody>
    </table>

    <table class="sign-table">
      <tr>
        <td>
          <div class="sign-line">ลงชื่อ ...................................................... ผู้จัดทำรายงาน</div>
          <div>(${escapeHtml(generatedBy.fullName)})</div>
          <div>ตำแหน่ง ${escapeHtml(generatedBy.department)}</div>
        </td>
        <td>
          <div class="sign-line">ลงชื่อ ...................................................... ผู้อนุมัติ / รับทราบ</div>
          <div>(......................................................)</div>
          <div>วันที่ ........ / ................ / ............</div>
        </td>
      </tr>
    </table>
  </div>
</body>
</html>`;
}

// 2. สร้างเอกสารใบสรุปผลการประเมินรายบุคคล/รายครั้ง (Single Evaluation Certificate/Receipt)
export function buildSingleEvaluationReportHtml({ evaluation, minScore = 1, maxScore = 5 }) {
  const title = 'เอกสารสรุปผลการประเมินรายครั้ง (Evaluation Summary Report)';
  const items = Array.isArray(evaluation.items) ? evaluation.items : [];

  const rowsHtml = items.map((it, idx) => `
    <tr>
      <td class="text-center">${idx + 1}</td>
      <td>${escapeHtml(it.topicLabel)}</td>
      <td class="text-center"><strong>${escapeHtml(it.score)} / ${maxScore}</strong></td>
      <td>${escapeHtml(getQualityText(Number(it.score), minScore, maxScore))}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
  ${buildPrintableStyles()}
</head>
<body>
  <div class="doc-container">
    <div class="doc-header">
      <h1 class="doc-title">${escapeHtml(title)}</h1>
      <p class="doc-subtitle">เลขที่อ้างอิงเอกสาร: ${escapeHtml(evaluation.id)}</p>
    </div>

    <div class="meta-box">
      <table class="meta-table">
        <tr>
          <td style="width: 55%;"><strong>ชื่อ-นามสกุล ผู้ประเมิน:</strong> ${escapeHtml(evaluation.evaluatorName)}</td>
          <td style="width: 45%;"><strong>วันที่บันทึกผล:</strong> ${escapeHtml(formatThaiDateTime(evaluation.createdAt))}</td>
        </tr>
        <tr>
          <td><strong>ตำแหน่ง / แผนก:</strong> ${escapeHtml(evaluation.department)}</td>
          <td><strong>คะแนนเฉลี่ยรวม:</strong> <strong>${Number(evaluation.averageScore || 0).toFixed(2)} / ${maxScore}.00</strong> (${escapeHtml(getQualityText(Number(evaluation.averageScore || 0), minScore, maxScore))})</td>
        </tr>
      </table>
    </div>

    <div class="section-heading">รายละเอียดผลการให้คะแนนรายหัวข้อ</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 10%;" class="text-center">ลำดับ</th>
          <th style="width: 52%;">หัวข้อที่ทำการประเมิน</th>
          <th style="width: 16%;" class="text-center">คะแนนที่ได้</th>
          <th style="width: 22%;">เกณฑ์ประเมิน</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="section-heading">ข้อเสนอแนะ / หมายเหตุเพิ่มเติม</div>
    <div class="comment-box">
      ${escapeHtml(evaluation.comment || '-')}
    </div>

    <table class="sign-table">
      <tr>
        <td>
          <div class="sign-line">ลงชื่อ ...................................................... ผู้ประเมิน</div>
          <div>(${escapeHtml(evaluation.evaluatorName)})</div>
          <div>${escapeHtml(evaluation.department)}</div>
        </td>
        <td>
          <div class="sign-line">ลงชื่อ ...................................................... ผู้ตรวจสอบ</div>
          <div>(......................................................)</div>
          <div>วันที่ ........ / ................ / ............</div>
        </td>
      </tr>
    </table>
  </div>
</body>
</html>`;
}

// เปิดหน้าต่างพิมพ์ / บันทึกเป็น PDF
export function printHtmlDocument(htmlContent) {
  const printWin = window.open('', '_blank', 'width=920,height=780');
  if (!printWin) {
    throw new Error('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาต Pop-up เพื่อพิมพ์หรือบันทึกเป็น PDF');
  }
  printWin.document.open();
  printWin.document.write(htmlContent);
  printWin.document.close();
  printWin.focus();
  setTimeout(() => {
    printWin.print();
  }, 450);
}

// ดาวน์โหลดเป็นไฟล์เอกสาร Microsoft Word (.doc)
export function downloadWordDocument(htmlContent, filename) {
  const wordCompatibleHtml = htmlContent.replace(
    '<html lang="th">',
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="th">'
  );
  const blob = new Blob(['\uFEFF', wordCompatibleHtml], {
    type: 'application/msword;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.doc') ? filename : `${filename}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
