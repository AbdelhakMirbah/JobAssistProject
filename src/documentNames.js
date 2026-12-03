import path from 'path';

export function safeSegment(value, fallback = 'Job') {
  const safe = String(value || '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
  return safe || fallback;
}

export function documentNames(company, jobId) {
  const companySegment = safeSegment(company, 'Company');
  const jobSegment = safeSegment(jobId, 'Custom');
  return {
    cvName: `CV_${companySegment}_${jobSegment}.pdf`,
    letterName: `Lettre_${companySegment}_${jobSegment}.pdf`
  };
}

export function documentPaths(outputDir, company, jobId) {
  const names = documentNames(company, jobId);
  return {
    ...names,
    cvPdfPath: path.join(outputDir, names.cvName),
    letterPdfPath: path.join(outputDir, names.letterName)
  };
}
