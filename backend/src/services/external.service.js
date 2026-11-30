const axios = require('axios');
const FormData = require('form-data');

function serviceUrl(url, hostport, localFallback) {
  if (url) return url;
  if (hostport) return `http://${hostport}`;
  return localFallback;
}

// The AI service root serves /api/analyze/frame (port 8000 for local development).
const AI_URL = serviceUrl(process.env.AI_SERVICE_URL, process.env.AI_SERVICE_HOSTPORT, 'http://127.0.0.1:8000');
const MAP_URL = serviceUrl(process.env.MAP_SERVICE_URL, process.env.MAP_SERVICE_HOSTPORT, 'http://127.0.0.1:8001');

// Hosted model services can need extra time to wake up and load their weights.
const AI_ANALYSIS_TIMEOUT_MS = Number(process.env.AI_ANALYSIS_TIMEOUT_MS) || 300000;
const aiClient = axios.create({ baseURL: AI_URL, timeout: AI_ANALYSIS_TIMEOUT_MS });
const mapClient = axios.create({ baseURL: MAP_URL, timeout: 10000 });

async function analyzeFrame(fileBuffer, filename, cameraId, roomCapacity = 50) {
  const form = new FormData();
  form.append('file', fileBuffer, { filename: filename || 'frame.jpg' });
  form.append('camera_id', cameraId);
  form.append('room_capacity', String(roomCapacity));
  try {
    const res = await aiClient.post('/api/analyze/frame', form, { headers: form.getHeaders() });
    return res.data;
  } catch (err) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
      const timeoutError = new Error(
        `AI analysis timed out after ${Math.round(AI_ANALYSIS_TIMEOUT_MS / 1000)} seconds. ` +
        'The analysis service may still be starting or may be busy. Please retry shortly.'
      );
      timeoutError.status = 504;
      timeoutError.cause = err;
      throw timeoutError;
    }
    throw err;
  }
}

async function getAIHealth() {
  const res = await aiClient.get('/api/health');
  return res.data;
}

async function getDemoMap() {
  const res = await mapClient.get('/api/maps/demo');
  return res.data;
}

async function getMap(mapId) {
  const res = await mapClient.get(`/api/maps/${mapId}`);
  return res.data;
}

async function uploadDxf(buffer, filename) {
  const form = new FormData();
  form.append('file', buffer, { filename });
  const res = await mapClient.post('/api/maps/upload', form, {
    headers: form.getHeaders(),
    timeout: 30000,
  });
  return res.data;
}

async function createDraftMap(graph) {
  const res = await mapClient.post('/api/maps/draft', graph);
  return res.data;
}

async function updateDraftMap(mapId, graph) {
  const res = await mapClient.put(`/api/maps/${mapId}/draft`, graph);
  return res.data;
}

async function restoreMap(mapData) {
  const res = await mapClient.post('/api/maps/restore', { mapData });
  return res.data;
}

async function calculateRoute(mapId, startNode, algorithm = 'astar') {
  const res = await mapClient.post('/api/routes/calculate', { mapId, startNode, algorithm });
  return res.data;
}

async function reroute(mapId, cameraId, nodeId, riskLevel, startNode) {
  const res = await mapClient.post('/api/routes/reroute', { mapId, cameraId, nodeId, riskLevel, startNode });
  return res.data;
}

async function resetHazard(mapId, nodeId) {
  const res = await mapClient.post('/api/routes/reset-hazard', { mapId, nodeId });
  return res.data;
}

async function resetAllHazards(mapId) {
  const res = await mapClient.post('/api/routes/reset-all', { mapId });
  return res.data;
}

async function getMapHealth() {
  const res = await mapClient.get('/api/health');
  return res.data;
}

module.exports = {
  analyzeFrame, getAIHealth, getDemoMap, getMap, uploadDxf, createDraftMap,
  calculateRoute, reroute, resetHazard, resetAllHazards, getMapHealth, updateDraftMap, restoreMap,
};
