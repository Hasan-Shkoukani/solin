const express = require('express');
const router = express.Router();
const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');

// Path to the Excel timetable file
const filePath = path.join(__dirname, '..', 'data', 'timetable.xlsx');

const parseTimeString = (timeStr) => {
  if (!timeStr) return { startTime: '', endTime: '' };
  const parts = timeStr.split('-').map(t => t.trim());
  return {
    startTime: parts[0] || '',
    endTime: parts[1] || ''
  };
};

const formatDay = (dayStr) => {
  if (!dayStr) return '';
  const match = dayStr.match(/\((.*?)\)/);
  return match ? match[1].trim() : dayStr.trim();
};

const formatLocation = (locationStr) => {
  return locationStr ? String(locationStr).trim() : '';
};

// The workbook is parsed once and reused until the file changes, instead of on every request.
let cache = { mtimeMs: 0, entries: [] };

async function loadEntries() {
  const { mtimeMs } = await fs.promises.stat(filePath);
  if (cache.mtimeMs === mtimeMs) return cache.entries;

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return null;

  const entries = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber < 4) return; // Skip headers
    const location = formatLocation(row.getCell(1).value);

    // cells are 1-based, so the last column is cellCount itself
    for (let i = 5; i <= row.cellCount; i++) {
      const value = row.getCell(i).value;
      if (!value) continue;

      const title = String(value).trim();
      const { startTime, endTime } = parseTimeString(String(worksheet.getCell(3, i).value || '').trim());
      entries.push({
        key: title.replace(/\s+/g, '').toUpperCase(),
        title,
        day: formatDay(String(worksheet.getCell(2, i).value || '').trim()),
        startTime,
        endTime,
        location
      });
    }
  });

  cache = { mtimeMs, entries };
  return entries;
}

router.get('/:courseCode', async (req, res) => {
  const startedAt = Date.now();
  const searchCode = req.params.courseCode.replace(/\s+/g, '').toUpperCase();

  try {
    let entries;
    try {
      entries = await loadEntries();
    } catch (err) {
      if (err.code === 'ENOENT') {
        return res.status(404).json({ message: "Timetable file not found" });
      }
      throw err;
    }
    if (!entries) {
      return res.status(404).json({ message: "No worksheet found in timetable file" });
    }

    const results = entries
      .filter(e => e.key.includes(searchCode))
      .map(({ key, ...rest }) => rest);

    if (results.length === 0) {
      return res.status(404).json({
        message: `No schedule found for course code: ${searchCode}`,
        courseCode: searchCode,
        searchAttempts: entries.length
      });
    }

    res.json({
      schedule: results,
      courseCode: searchCode,
      matchCount: results.length,
      searchAttempts: entries.length,
      processingTime: `${Date.now() - startedAt}ms`
    });
  } catch (err) {
    console.error('[Timetable] Error:', err);
    res.status(500).json({
      message: "Failed to parse timetable",
      courseCode: searchCode
    });
  }
});

module.exports = router;
