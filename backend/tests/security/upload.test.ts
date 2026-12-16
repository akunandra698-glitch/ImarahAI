import { describe, it, expect } from 'vitest';
import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('File Upload Security Tests', () => {
  const baseURL = 'http://localhost:3000';

  it('should REJECT uploading an executable (.sh) file', async () => {
    // Create a dummy malicious script
    const maliciousFilePath = path.join(__dirname, 'malicious.sh');
    fs.writeFileSync(maliciousFilePath, '#!/bin/bash\necho "hacked"');

    const res = await request(baseURL)
      .post('/api/reports')
      .field('description', 'Test report with malicious file')
      .field('latitude', '-6.2')
      .field('longitude', '106.8')
      .attach('evidence', maliciousFilePath);
    
    // Clean up
    fs.unlinkSync(maliciousFilePath);

    // We expect a 400 Bad Request or 415 Unsupported Media Type for non-image/video files
    // But currently the system accepts it and returns 201
    expect(res.status).not.toBe(201); 
  });
});
