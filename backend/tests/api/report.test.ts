import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import express from 'express';
// We just test the endpoint directly against localhost:3000

describe('Report API Tests', () => {
  const baseURL = 'http://localhost:3000';

  it('should return 400 when missing required fields (description, latitude, longitude)', async () => {
    const res = await request(baseURL)
      .post('/api/reports')
      .send({
        description: '', // empty
        latitude: 'abc', // invalid
        longitude: null,
      });
      
    // Ideally it should return 400 Bad Request
    // But currently the code throws 500 or saves NaN
    // We will expect 400 to show the failure.
    expect(res.status).toBe(400);
  });
});
