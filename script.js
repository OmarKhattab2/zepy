/**
 * SmartHelm - Full Dashboard Logic
 * Features: Integrated 3D Viewport, USB, WebSocket, Demo Mode.
 */

// ⚠️ REPLACE THIS URL WITH YOUR RENDER BACKEND URL
const RENDER_BACKEND_URL = 'https://aegis-backend-xxxx.onrender.com';

(() => {
  'use strict';

  const CONFIG = {
    SERIAL_BAUD: 115200,
    DEMO_INTERVAL: 300,
    WS_RECONNECT_DELAY_MS: 3000,
    EVENT_COOLDOWN_MS: 4000
  };

  const STATE = {
    isUsbConnected: false,
    isWsConnected: false,
    isDemoMode: false,
    
    serialPort: null,
    serialReader: null,
    textDecoder: new TextDecoder(),
    serialBuffer: '',
    wsConnection: null,
    wsReconnectTimer: null,
    
    demoInterval: null,
    lastTelemetry: null,
    lastEventTime: 0
  };

  // DOM Elements
  const el = {
    btnDemo: document.getElementById('btnDemo'),
    btnUsb: document.getElementById('btnUsb'),
    btnWifi: document.getElementById('btnWifi'),
    btnDisconnect: document.getElementById('btnDisconnect'),
    modeTag: document.getElementById('modeTag'),
    connStatusText: document.getElementById('connStatusText'),
    
    hrValue: document.getElementById('hrValue'),
    tempValue: document.getElementById('tempValue'),
    fallStatus: document.getElementById('fallStatus'),
    wornStatus: document.getElementById('wornStatus'),
    batteryValue: document.getElementById('batteryValue'),
    batteryIcon: document.getElementById('batteryIcon'),
    
    mapMarker: document.getElementById('mapMarker'),
    gpsUpdate: document.getElementById('gpsUpdate'),
    lastUpdate: document.getElementById('lastUpdate'),
    
    riskLevelText: document.getElementById('riskLevelText'),
    riskIndicator: document.getElementById('riskIndicator'),
    fallRiskText: document.getElementById('fallRiskText'),
    movementText: document.getElementById('movementText'),
    eventLog: document.getElementById('eventLog'),
    
    // 3D Elements
    syncBadge: document.getElementById('syncBadge'),
    viewport3d: document.getElementById('helmetViewport3d'),
    canvas3d: document.getElementById('helmet3dCanvas'),
    rollValue: document.getElementById('rollValue'),
    pitchValue: document.getElementById('pitchValue'),
    yawValue: document.getElementById('yawValue'),
    setNeutralBtn: document.getElementById('setNeutralBtn'),
    resetCalBtn: document.getElementById('resetCalBtn')
  };

  // ==========================================
  // 1. Telemetry Normalization
  // ==========================================
  function normalizeTelemetry(raw, isSimulated = false) {
    if (!raw || typeof raw !== 'object') return null;
    const num = (v) => (v !== null && v !== undefined && v !== '') ? Number(v) : null;

    return {
      hr: num(raw.hr) || num(raw.bpm),
      temp: num(raw.temp) || num(raw.temperature),
      activity: raw.activity || 'Unknown',
      alert: raw.alert || 'NONE',
      risk: num(raw.risk) !== null ? num(raw.risk) : 0,
      roll: num(raw.roll),
      pitch: num(raw.pitch),
      yaw: num(raw.yaw),
      qx: num(raw.qx), qy: num(raw.qy), qz: num(raw.qz), qw: num(raw.qw),
      battery: num(raw.battery) || 100,
      sim: isSimulated || Boolean(raw.sim),
      timestamp: Date.now()
    };
  }

  // ==========================================
  // 2. Core UI Update
  // ==========================================
  function updateDashboard(data) {
    if (!data) return;
    STATE.lastTelemetry = data;

    const now = new Date();
    el.lastUpdate.textContent = now.toLocaleTimeString();
    el.gpsUpdate.textContent = now.toLocaleTimeString();
    el.mapMarker.style.display = 'block';

    if (data.hr) el.hrValue.textContent = Math.round(data.hr);
    if (data.temp) el.tempValue.textContent = data.temp.toFixed(1);

    const isFall = data.activity === 'Fall' || data.alert === 'FREE_FALL' || data.alert === 'IMPACT';
    if (isFall) {
      el.fallStatus.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-red"></i> <span class="text-red">Fall Detected</span>';
      logEvent(`Fall/Impact detected! (Risk: ${Math.round(data.risk)})`, 'red');
    } else {
      el.fallStatus.innerHTML = '<i class="fa-solid fa-circle-check text-green"></i> <span class="text-green">No Fall Detected</span>';
    }

    if (data.battery !== undefined) {
      el.batteryValue.textContent = data.battery;
      el.batteryIcon.style.opacity = '1';
      if (data.battery < 20) el.batteryIcon.className = 'fa-solid fa-battery-empty text-red ml-auto';
      else if (data.battery < 50) el.batteryIcon.className = 'fa-solid fa-battery-quarter text-yellow ml-auto';
      else el.batteryIcon.className = 'fa-solid fa-battery-three-quarters text-green ml-auto';
    }

    const risk = data.risk || 0;
    if (risk >= 70) {
      el.riskLevelText.textContent = 'HIGH'; el.riskLevelText.className = 'text-red';
      el.riskIndicator.style.borderColor = 'var(--danger)'; el.fallRiskText.textContent = 'HIGH'; el.fallRiskText.className = 'text-red';
    } else if (risk >= 40) {
      el.riskLevelText.textContent = 'MEDIUM'; el.riskLevelText.className = 'text-yellow';
      el.riskIndicator.style.borderColor = 'var(--warning)'; el.fallRiskText.textContent = 'MEDIUM'; el.fallRiskText.className = 'text-yellow';
    } else {
      el.riskLevelText.textContent = 'LOW'; el.riskLevelText.className = 'text-green';
      el.riskIndicator.style.borderColor = 'var(--success)'; el.fallRiskText.textContent = 'LOW'; el.fallRiskText.className = 'text-green';
    }
    
    el.riskIndicator.style.display = 'block';
    el.riskIndicator.style.left = `${Math.min(100, Math.max(0, risk))}%`;
    el.movementText.textContent = data.activity.toUpperCase();
    el.movementText.className = isFall ? 'text-red' : 'text-green';
    el.wornStatus.textContent = 'Worn — Detected';
    el.wornStatus.className = 'text-green';

    if (window.SmartHelm3D && window.SmartHelm3D.isReady()) {
      window.SmartHelm3D.update(data);
    }
  }

  function logEvent(msg, type) {
    const now = Date.now();
    if (now - STATE.lastEventTime < CONFIG.EVENT_COOLDOWN_MS) return;
    STATE.lastEventTime = now;

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const colorClass = type === 'red' ? 'text-red' : 'text-cyan';
    
    if (el.eventLog.children.length === 1 && el.eventLog.children[0].classList.contains('text-gray')) {
      el.eventLog.innerHTML = '';
    }

    const div = document.createElement('div');
    div.innerHTML = `<span class="${colorClass} font-bold">${time}</span> — ${msg}`;
    el.eventLog.prepend(div);
    if (el.eventLog.children.length > 5) el.eventLog.lastChild.remove();
  }

  // ==========================================
  // 3. Connection Management
  // ==========================================
  function updateConnectionUI() {
    const isConnected = STATE.isUsbConnected || STATE.isWsConnected || STATE.isDemoMode;
    el.btnDisconnect.disabled = !isConnected;
    el.btnUsb.disabled = isConnected;
    el.btnWifi.disabled = isConnected;
    el.btnDemo.disabled = isConnected;

    if (STATE.isDemoMode) {
      el.modeTag.textContent = 'DEMO MODE'; el.modeTag.style.color = 'var(--primary)'; el.modeTag.style.background = '#e0f2fe';
      el.connStatusText.textContent = 'SIMULATED'; el.connStatusText.className = 'text-cyan';
      el.syncBadge.style.display = 'block';
    } else if (STATE.isWsConnected) {
      el.modeTag.textContent = 'LIVE (WIFI)'; el.modeTag.style.color = 'var(--success)'; el.modeTag.style.background = '#dcfce7';
      el.connStatusText.textContent = 'ONLINE (Wi-Fi)'; el.connStatusText.className = 'text-green';
      el.syncBadge.style.display = 'block';
    } else if (STATE.isUsbConnected) {
      el.modeTag.textContent = 'LIVE (USB)'; el.modeTag.style.color = 'var(--success)'; el.modeTag.style.background = '#dcfce7';
      el.connStatusText.textContent = 'ONLINE (USB)'; el.connStatusText.className = 'text-green';
      el.syncBadge.style.display = 'block';
    } else {
      el.modeTag.textContent = 'OFFLINE'; el.modeTag.style.color = 'var(--text-muted)'; el.modeTag.style.background = '#f1f5f9';
      el.connStatusText.textContent = 'WAITING'; el.connStatusText.className = 'text-gray';
      el.syncBadge.style.display = 'none';
      
      el.hrValue.textContent = '—'; el.tempValue.textContent = '—';
      el.fallStatus.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Waiting';
      el.fallStatus.className = 'fall-status text-gray';
      el.mapMarker.style.display = 'none'; el.wornStatus.textContent = '—';
      el.batteryValue.textContent = '—'; el.riskIndicator.style.display = 'none';
      el.riskLevelText.textContent = 'UNKNOWN'; el.movementText.textContent = '—';
    }
  }

  // ==========================================
  // 4. Demo Mode
  // ==========================================
  function startDemo() {
    stopAllConnections();
    STATE.isDemoMode = true;
    updateConnectionUI();

    let phase = 0;
    STATE.demoInterval = setInterval(() => {
      phase += 0.15;
      const isFall = Math.random() > 0.95;
      const isHighRisk = Math.random() > 0.8;

      const simData = normalizeTelemetry({
        hr: isFall ? 130 + Math.random()*20 : 70 + Math.sin(phase)*10,
        temp: 30 + Math.sin(phase * 0.5) * 2,
        activity: isFall ? 'Fall' : (isHighRisk ? 'Running' : 'Walking'),
        risk: isFall ? 95 : (isHighRisk ? 60 : Math.random() * 30),
        alert: isFall ? 'IMPACT' : 'NONE',
        battery: 85,
        roll: Math.sin(phase) * 20,
        pitch: Math.cos(phase * 0.8) * 15,
        yaw: (phase * 15) % 360
      }, true);

      updateDashboard(simData);
    }, CONFIG.DEMO_INTERVAL);
    
    logEvent('Demo Mode started', 'cyan');
  }

  // ==========================================
  // 5. WebSocket (Wi-Fi)
  // ==========================================
  function connectWifi() {
    stopAllConnections();
    const url = RENDER_BACKEND_URL.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    STATE.wsConnection = new WebSocket(url);

    STATE.wsConnection.onopen = () => {
      STATE.isWsConnected = true; updateConnectionUI(); logEvent('Wi-Fi Backend Connected', 'cyan');
    };
    STATE.wsConnection.onmessage = (event) => {
      try {
        const raw = JSON.parse(event.data);
        if (raw.type === 'welcome') return;
        updateDashboard(normalizeTelemetry(raw));
      } catch (err) {}
    };
    STATE.wsConnection.onclose = () => {
      STATE.isWsConnected = false; updateConnectionUI();
      if (!STATE.isDemoMode && !STATE.isUsbConnected && el.btnWifi.disabled) {
        STATE.wsReconnectTimer = setTimeout(connectWifi, CONFIG.WS_RECONNECT_DELAY_MS);
      }
    };
  }

  // ==========================================
  // 6. Web Serial (USB)
  // ==========================================
  async function connectUsb() {
    if (!('serial' in navigator)) return alert('Web Serial API not supported. Use Chrome/Edge.');
    try {
      stopAllConnections();
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: CONFIG.SERIAL_BAUD });
      
      STATE.serialPort = port; STATE.isUsbConnected = true; STATE.textDecoder = new TextDecoder(); STATE.serialBuffer = '';
      updateConnectionUI(); logEvent('USB Connected', 'cyan');

      while (port.readable && STATE.isUsbConnected) {
        const reader = port.readable.getReader();
        STATE.serialReader = reader;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) parseSerialChunk(STATE.textDecoder.decode(value, { stream: true }));
          }
        } finally { reader.releaseLock(); }
      }
    } catch (err) { disconnectAll(); }
  }

  function parseSerialChunk(chunk) {
    STATE.serialBuffer += chunk;
    let startIdx = 0;
    while (startIdx < STATE.serialBuffer.length) {
      const openIdx = STATE.serialBuffer.indexOf('{', startIdx);
      if (openIdx === -1) { STATE.serialBuffer = ''; return; }

      let depth = 0, inStr = false, esc = false, closeIdx = -1;
      for (let i = openIdx; i < STATE.serialBuffer.length; i++) {
        const c = STATE.serialBuffer[i];
        if (esc) { esc = false; continue; }
        if (c === '\\' && inStr) { esc = true; continue; }
        if (c === '"') { inStr = !inStr; continue; }
        if (!inStr) {
          if (c === '{') depth++;
          else if (c === '}') { depth--; if (depth === 0) { closeIdx = i; break; } }
        }
      }
      if (closeIdx === -1) { STATE.serialBuffer = STATE.serialBuffer.slice(openIdx); return; }
      
      const jsonStr = STATE.serialBuffer.slice(openIdx, closeIdx + 1);
      startIdx = closeIdx + 1;
      try { updateDashboard(normalizeTelemetry(JSON.parse(jsonStr))); } catch (e) {}
    }
    STATE.serialBuffer = STATE.serialBuffer.slice(startIdx);
  }

  // ==========================================
  // 7. Teardown
  // ==========================================
  async function disconnectAll() {
    STATE.isDemoMode = false; if (STATE.demoInterval) clearInterval(STATE.demoInterval);
    if (STATE.wsReconnectTimer) clearTimeout(STATE.wsReconnectTimer);
    if (STATE.wsConnection) { STATE.wsConnection.close(); STATE.wsConnection = null; }
    if (STATE.serialReader) { try { await STATE.serialReader.cancel(); } catch(e){} STATE.serialReader = null; }
    if (STATE.serialPort) { try { await STATE.serialPort.close(); } catch(e){} STATE.serialPort = null; }
    STATE.isWsConnected = false; STATE.isUsbConnected = false; updateConnectionUI();
  }
  function stopAllConnections() {
    if (STATE.demoInterval) { clearInterval(STATE.demoInterval); STATE.demoInterval = null; STATE.isDemoMode = false; }
  }

  // ==========================================
  // 8. Highly Accurate 3D Model (Three.js)
  // ==========================================
  const SmartHelm3D = (() => {
    let scene, camera, renderer, controls, helmetGroup;
    let ready = false;
    
    // Quaternions for smooth, accurate tracking
    let rawQuat = new THREE.Quaternion();
    let neutralQuat = new THREE.Quaternion();
    let targetQuat = new THREE.Quaternion();
    
    // Base rotation to align MPU6050 (Z-up) with Three.js (Y-up)
    const baseRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

    function init() {
      if (!window.THREE || ready) return;
      const width = el.viewport3d.clientWidth || 800;
      const height = el.viewport3d.clientHeight || 500;

      scene = new THREE.Scene();
      
      // Camera
      camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
      camera.position.set(0, 1.5, 5);

      // Renderer
      renderer = new THREE.WebGLRenderer({ canvas: el.canvas3d, antialias: true, alpha: true });
      renderer.setSize(width, height, false);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      // Lighting for realism
      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
      keyLight.position.set(5, 5, 5);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.8);
      fillLight.position.set(-5, 2, 2);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffffff, 1);
      rimLight.position.set(0, -5, -5);
      scene.add(rimLight);

      // Build Helmet
      helmetGroup = new THREE.Group();
      
      // 1. Main Shell
      const shellGeo = new THREE.SphereGeometry(1.4, 64, 64, 0, Math.PI * 2, 0, Math.PI * 0.55);
      // Scale it slightly to make it look more like a safety helmet (not a perfect ball)
      shellGeo.scale(1.0, 0.9, 1.1);
      const shellMat = new THREE.MeshStandardMaterial({ 
        color: 0xf59e0b, // Safety Yellow
        roughness: 0.4, 
        metalness: 0.1,
        envMapIntensity: 1.0
      });
      const shell = new THREE.Mesh(shellGeo, shellMat);
      shell.position.y = 0.5;
      shell.castShadow = true;
      shell.receiveShadow = true;
      helmetGroup.add(shell);

      // 2. Front Brim
      const brimGeo = new THREE.CylinderGeometry(1.5, 1.6, 0.1, 64, 1, false, -Math.PI * 0.4, Math.PI * 0.8);
      const brim = new THREE.Mesh(brimGeo, shellMat);
      brim.position.set(0, 0.5, 0.1);
      brim.castShadow = true;
      helmetGroup.add(brim);

      // 3. Internal Suspension (Headband)
      const bandGeo = new THREE.TorusGeometry(0.9, 0.05, 16, 64);
      const bandMat = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.8 });
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.4;
      helmetGroup.add(band);

      // 4. MPU6050 Sensor Board (Inside) to show orientation
      const boardGeo = new THREE.BoxGeometry(0.3, 0.05, 0.3);
      const boardMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.5 }); // PCB Green
      const sensorBoard = new THREE.Mesh(boardGeo, boardMat);
      sensorBoard.position.set(0, 1.2, 0); // Top center inside
      
      const chipGeo = new THREE.BoxGeometry(0.1, 0.02, 0.1);
      const chipMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.8, roughness: 0.2 });
      const chip = new THREE.Mesh(chipGeo, chipMat);
      chip.position.y = 0.035;
      sensorBoard.add(chip);
      
      helmetGroup.add(sensorBoard);

      // 5. MAX30102 Heart Rate Sensor (Forehead pad)
      const maxGeo = new THREE.BoxGeometry(0.15, 0.02, 0.15);
      const maxMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.4 }); // Redish PCB
      const maxSensor = new THREE.Mesh(maxGeo, maxMat);
      maxSensor.position.set(0, 0.5, 1.2); // Front forehead
      helmetGroup.add(maxSensor);

      scene.add(helmetGroup);

      // Ground plane for shadow
      const planeGeo = new THREE.PlaneGeometry(10, 10);
      const planeMat = new THREE.ShadowMaterial({ opacity: 0.15 });
      const plane = new THREE.Mesh(planeGeo, planeMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = -0.5;
      plane.receiveShadow = true;
      scene.add(plane);

      // Controls
      if (typeof THREE.OrbitControls === 'function') {
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.enablePan = false;
        controls.minDistance = 2;
        controls.maxDistance = 8;
        controls.target.set(0, 0.5, 0);
      }

      ready = true;
      animate();
    }

    function animate() {
      requestAnimationFrame(animate);
      if (!ready) return;

      if (helmetGroup) {
        // Smooth interpolation (Slerp) for high accuracy and no jitter
        helmetGroup.quaternion.slerp(targetQuat, 0.15);
      }
      if (controls) controls.update();
      renderer.render(scene, camera);
    }

    function update(data) {
      if (!ready) return;

      // 1. Calculate Raw Quaternion from incoming data
      if (data.qw !== null && data.qx !== null) {
        rawQuat.set(data.qx, data.qy, data.qz, data.qw).normalize();
      } else if (data.roll !== null) {
        const d = Math.PI / 180;
        // MPU6050 standard orientation: Roll(X), Pitch(Y), Yaw(Z) -> mapped to Three.js
        const e = new THREE.Euler(data.roll * d, data.pitch * d, data.yaw * d, 'XYZ');
        rawQuat.setFromEuler(e);
      } else {
        return;
      }

      // 2. Apply Neutral Offset and Base Alignment
      const relQuat = neutralQuat.clone().invert().multiply(rawQuat).normalize();
      targetQuat.copy(baseRotation).multiply(relQuat).normalize();

      // 3. Update Text Readouts
      if (data.roll !== null) el.rollValue.textContent = data.roll.toFixed(1) + '°';
      if (data.pitch !== null) el.pitchValue.textContent = data.pitch.toFixed(1) + '°';
      if (data.yaw !== null) el.yawValue.textContent = data.yaw.toFixed(1) + '°';
    }

    function setNeutral() { if (ready) neutralQuat.copy(rawQuat); }
    function resetCal() { if (ready) neutralQuat.identity(); }

    function resize() {
      if (!ready) return;
      const w = el.viewport3d.clientWidth;
      const h = el.viewport3d.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }

    return { init, update, setNeutral, resetCal, resize, isReady: () => ready };
  })();

  window.SmartHelm3D = SmartHelm3D;

  // ==========================================
  // 9. Listeners & Init
  // ==========================================
  el.btnDemo.addEventListener('click', startDemo);
  el.btnWifi.addEventListener('click', connectWifi);
  el.btnUsb.addEventListener('click', connectUsb);
  el.btnDisconnect.addEventListener('click', disconnectAll);

  el.setNeutralBtn.addEventListener('click', () => SmartHelm3D.setNeutral());
  el.resetCalBtn.addEventListener('click', () => SmartHelm3D.resetCal());

  window.addEventListener('resize', () => {
    SmartHelm3D.resize();
  });

  // Initialize
  updateConnectionUI();
  
  // Delay 3D init slightly to ensure CSS grid is fully rendered and dimensions are correct
  setTimeout(() => {
    SmartHelm3D.init();
  }, 200);

})();