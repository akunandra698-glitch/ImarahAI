import axios from 'axios';

export const reverseGeocode = async (lat: number, lon: number): Promise<string | null> => {
  try {
    // OpenStreetMap Nominatim API for Reverse Geocoding (with strict timeout so report creation never hangs)
    const res = await axios.get(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`, {
      headers: { 'User-Agent': 'ImarahAI-System/1.0 (local-dev)' },
      timeout: 3500,
    });
    return res.data?.display_name || null;
  } catch (error: any) {
    console.warn('[Geocoder] Reverse geocoding skipped/timed out:', error?.message || error);
    return null;
  }
};
