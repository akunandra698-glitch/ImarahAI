const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:3000/api';
let citizenToken = '';
let adminToken = '';

async function runTests() {
  console.log('--- STARTING MAJRAAI INTEGRATION TESTS ---');
  let passed = 0;
  let failed = 0;
  const bugs = [];

  const assert = (condition, msg) => {
    if (condition) {
      console.log(`[PASS] ${msg}`);
      passed++;
    } else {
      console.error(`[FAIL] ${msg}`);
      bugs.push(msg);
      failed++;
    }
  };

  try {
    // 1. Auth Tests
    console.log('\n--- AUTHENTICATION ---');
    try {
      const adminLogin = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin.demo@example.test', password: 'password' })
      });
      const adminRes = await adminLogin.json();
      adminToken = adminRes.token;
      if (!adminToken) console.error("Admin login response:", adminRes);
      assert(!!adminToken, 'Admin login successful');
    } catch (e) {
      assert(false, `Admin login failed: ${e.message}`);
    }



    // 2. Multi-Infrastructure Category Fetch
    console.log('\n--- MULTI-INFRASTRUCTURE ---');
    let categories = [];
    try {
      const catReq = await fetch(`${BASE_URL}/report-categories`);
      const catRes = await catReq.json();
      categories = catRes.categories;
      assert(categories && categories.length > 0, 'Fetched categories successfully');
      
      const drainCat = categories.find(c => c.id === 'DRAINAGE');
      if (!drainCat) console.error("Categories found:", categories.map(c=>c.id));
      assert(drainCat !== undefined, 'DRAINAGE category exists');
      
      if (drainCat) {
        const subReq = await fetch(`${BASE_URL}/report-categories/${drainCat.id}/subcategories`);
        const subRes = await subReq.json();
        assert(subRes.subcategories.length > 0, 'Fetched DRAINAGE subcategories successfully');
      }
    } catch (e) {
      assert(false, `Category fetch failed: ${e.message}`);
    }

    // 3. Report Submission
    console.log('\n--- REPORT SUBMISSION ---');
    let trackingCode = '';
    let reportId = '';
    try {
      fs.writeFileSync('dummy.jpg', 'fake image content');
      
      const boundary = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
      let data = '';
      data += `--${boundary}\r\nContent-Disposition: form-data; name="description"\r\n\r\nTest report for pothole\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="latitude"\r\n\r\n-6.2088\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="longitude"\r\n\r\n106.8456\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="address"\r\n\r\nTest Street 123\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="category"\r\n\r\nROAD\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="subcategory"\r\n\r\nPOTHOLE\r\n`;
      data += `--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="dummy.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`;
      data += fs.readFileSync('dummy.jpg', 'binary') + '\r\n';
      data += `--${boundary}--\r\n`;

      const reportReq = await fetch(`${BASE_URL}/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: Buffer.from(data, 'binary')
      });
      const reportRes = await reportReq.json();
      
      trackingCode = reportRes.trackingCode;
      reportId = reportRes.report?.id;
      assert(!!trackingCode, `Report submitted successfully: ${trackingCode}`);
      
      fs.unlinkSync('dummy.jpg');
    } catch (e) {
      assert(false, `Report submission failed: ${e.message}`);
      if (fs.existsSync('dummy.jpg')) fs.unlinkSync('dummy.jpg');
    }

    await new Promise(r => setTimeout(r, 2000));

    // 4. Verification Check
    console.log('\n--- VERIFICATION ENGINE ---');
    if (reportId && adminToken) {
      try {
        const checkReq = await fetch(`${BASE_URL}/reports/${reportId}`, {
          headers: { Authorization: `Bearer ${adminToken}` }
        });
        const repRes = await checkReq.json();
        const rep = repRes.report;
        assert(rep.verification !== null, 'Verification record was created');
        if (rep.verification) {
          assert(rep.verification.contentConsistency === 'UNDETERMINED', 'Missing content evidence produces an honest undetermined state');
          assert(rep.verification.locationConsistency === 'UNDETERMINED', 'Missing location evidence produces an honest undetermined state');
          assert(rep.verification.aiGenerationAssessment === 'INCONCLUSIVE' || rep.verification.aiGenerationAssessment === 'UNDETERMINED', 'Provider failures do not produce fabricated successful results');
          assert(rep.verification.evidenceQuality === 'LOW', 'Fake image missing valid bytes got LOW quality');
        }
      } catch (e) {
        assert(false, `Verification fetch failed: ${e.message}`);
      }
    } else {
      console.log('[SKIP] Verification Check - Requires reportId and adminToken');
    }

    // 5. Verification Queue (Government Dashboard)
    console.log('\n--- VERIFICATION QUEUE ---');
    if (adminToken) {
      try {
        const queueReq = await fetch(`${BASE_URL}/reports/verification/queue`, {
          headers: { Authorization: `Bearer ${adminToken}` }
        });
        const queueRes = await queueReq.json();
        assert(Array.isArray(queueRes.queue), 'Verification queue fetched successfully');
        
        const filteredReq = await fetch(`${BASE_URL}/reports/verification/queue?filter=location`, {
          headers: { Authorization: `Bearer ${adminToken}` }
        });
        const filteredRes = await filteredReq.json();
        assert(Array.isArray(filteredRes.queue), 'Verification queue with filter fetched successfully');
      } catch (e) {
        assert(false, `Verification queue fetch failed: ${e.message}`);
      }
    } else {
      console.log('[SKIP] Verification Queue - Requires adminToken');
    }

  } catch (err) {
    console.error('Fatal error in test suite:', err);
  }

  console.log('\n--- TEST SUMMARY ---');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  
  if (bugs.length > 0) {
    console.log('\nFound Bugs:');
    bugs.forEach(b => console.log(`- ${b}`));
  }
}

runTests();
