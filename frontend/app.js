/**
 * Muji Home Interactive App Logic
 * 
 * This file handles all UI interactions, data fetching, and device control.
 * 
 * DATA SOURCE:
 *   - By default, the app uses local mock data (getMockData()) so it works
 *     without any backend.
 *   - To connect to the live AWS backend, set USE_LIVE_API = true and paste
 *     your API Gateway endpoint URL below.
 */

// ==============================================================================
// AWS API Gateway Configuration
// ==============================================================================
// IMPORTANT: After deploying your CloudFormation stack, paste the
//            ApiGatewayEndpoint output value here.
//            Example: "https://abc123def4.execute-api.ap-southeast-1.amazonaws.com/prod/data"
const API_GATEWAY_URL = (typeof CONFIG !== 'undefined' && CONFIG.API_GATEWAY_URL) ? CONFIG.API_GATEWAY_URL : "YOUR_API_GATEWAY_ENDPOINT_HERE";

// Set to true to fetch live data from AWS (Lambda → DynamoDB).
// Set to false to use offline mock data for local development.
const USE_LIVE_API = (typeof CONFIG !== 'undefined' && CONFIG.USE_LIVE_API !== undefined) ? CONFIG.USE_LIVE_API : true;
// ==============================================================================

const REFRESH_INTERVAL_MS = 5000;
let localDeviceState = {}; // Stores state for optimistic UI updates
let latestDeviceData = [];  // Single source of truth for both views

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    setupNavigation();
    setupFloorplanHotspots();
    setupModalClose();

    // Initial fetch to populate UI
    fetchData();
    // Simulate real-time dashboard refresh
    setInterval(fetchData, REFRESH_INTERVAL_MS);
}

// ==========================================
// App Navigation
// ==========================================
function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            // Remove active from all
            navItems.forEach(nav => nav.classList.remove('active'));
            document.querySelectorAll('.view-section').forEach(view => view.classList.add('hidden'));

            // Set clicked active
            const targetId = e.currentTarget.getAttribute('data-target');
            e.currentTarget.classList.add('active');
            document.getElementById(targetId).classList.remove('hidden');
        });
    });
}

// ==========================================
// Data Fetching & Mocking
// ==========================================
async function fetchData() {
    // ALWAYS start with mock data as the base template.
    // This guarantees all 6 device cards are always shown, even
    // when the simulator is not broadcasting or the API is down.
    let baseDevices = getMockData();

    // Build a lookup map of known device IDs for quick filtering
    const knownIds = new Set(baseDevices.map(d => d.device_id));

    try {
        if (USE_LIVE_API && API_GATEWAY_URL !== "YOUR_API_GATEWAY_ENDPOINT_HERE") {
            // ============================================================
            // LIVE MODE: Fetch real data from AWS API Gateway → Lambda → DynamoDB
            // ============================================================
            const response = await fetch(API_GATEWAY_URL);
            if (!response.ok) throw new Error(`API returned ${response.status}`);
            const liveItems = JSON.parse(await response.text());
            console.log('Live data received from AWS:', liveItems);

            // Merge live data ON TOP of mock defaults.
            // Only known device IDs are accepted (filters out stale/unknown entries).
            const liveMap = {};
            liveItems.forEach(item => {
                if (knownIds.has(item.device_id)) {
                    liveMap[item.device_id] = item;
                }
            });

            // Overlay live data onto the base, keeping mock defaults for
            // any device that has no live data yet (shows as "offline").
            baseDevices = baseDevices.map(mockDevice => {
                if (liveMap[mockDevice.device_id]) {
                    return { ...mockDevice, ...liveMap[mockDevice.device_id] };
                }
                return mockDevice; // No live data → use mock defaults
            });
        }
    } catch (e) {
        console.error('Fetch error (using offline defaults):', e);
        // On error, baseDevices already holds all 6 mock entries — nothing to do
    }

    // Apply any local UI state overrides (optimistic updates from sliders/dials)
    baseDevices = baseDevices.map(device => {
        if (localDeviceState[device.device_id]) {
            return { ...device, ...localDeviceState[device.device_id] };
        }
        return device;
    });

    // Store as the single source of truth for both dashboard and floorplan
    latestDeviceData = baseDevices;

    renderDashboard(baseDevices);
    updateFloorplanStatuses(baseDevices);
}

// Send control command to AWS IoT 
function sendCommand(deviceId, payload) {
    console.log(`📡 [MOCK AWS IoT Command] Sending to ${deviceId}:`, payload);
    // Optimistically update local state so the UI reflects instantly
    if (!localDeviceState[deviceId]) localDeviceState[deviceId] = {};
    Object.assign(localDeviceState[deviceId], payload);

    // trigger a re-render
    fetchData();
}

// ==========================================
// View 1: Floorplan & Custom Modals
// ==========================================
function setupFloorplanHotspots() {
    const hotspots = document.querySelectorAll('.hotspot');
    hotspots.forEach(spot => {
        spot.addEventListener('click', () => {
            const deviceId = spot.getAttribute('data-device');
            openControlModal(deviceId);
        });
    });
}

function updateFloorplanStatuses(devices) {
    devices.forEach(dev => {
        const spot = document.querySelector(`.hotspot[data-device="${dev.device_id}"] i`);
        if (!spot) return;

        // Add visual cues to the hotspots if devices are ON
        let isActive = false;
        if (dev.type === 'light' && dev.state === 'ON') isActive = true;
        if (dev.type === 'ac' && dev.state === 'COOLING') isActive = true;
        if (dev.type === 'speaker' && dev.playing) isActive = true;

        if (isActive) {
            spot.style.color = 'var(--accent-on)';
            spot.style.borderColor = 'var(--accent-on)';
        } else {
            spot.style.color = 'var(--muji-dark-wood)';
            spot.style.borderColor = 'var(--muji-wood)';
        }
    });
}


// --- Modal UI Engine ---

function setupModalClose() {
    document.getElementById('close-modal').addEventListener('click', () => {
        document.getElementById('control-modal').classList.add('hidden');
    });
}

function openControlModal(deviceId) {
    // Use the globally stored data (same data that populates the dashboard)
    // Merge with any local state overrides so floorplan and dashboard stay in sync
    const mergedData = (latestDeviceData.length > 0 ? latestDeviceData : getMockData()).map(d => {
        if (localDeviceState[d.device_id]) {
            return { ...d, ...localDeviceState[d.device_id] };
        }
        return d;
    });
    const device = mergedData.find(d => d.device_id === deviceId);
    if (!device) return;

    const modalBody = document.getElementById('modal-body');
    modalBody.innerHTML = ''; // clear

    if (device.type === 'temperature') { // Sensors (dev-001, dev-006)
        const tmpl = document.getElementById('modal-sensor-control').content.cloneNode(true);
        modalBody.appendChild(tmpl);
        initSensorModal(device);
    }
    else if (device.device_id === 'dev-003') { // Light
        const tmpl = document.getElementById('modal-light-control').content.cloneNode(true);
        modalBody.appendChild(tmpl);
        initLightDragControl(device);
    }
    else if (device.device_id === 'dev-004') { // AC – Gamepad Pad
        const tmpl = document.getElementById('modal-ac-control').content.cloneNode(true);
        modalBody.appendChild(tmpl);
        initACPadControl(device);
    }
    else if (device.device_id === 'dev-005') { // Speaker – Volume Slider
        const tmpl = document.getElementById('modal-speaker-control').content.cloneNode(true);
        modalBody.appendChild(tmpl);
        initSpeakerSlider(device);
    }
    else {
        // Fallback for simple sensors/locks
        modalBody.innerHTML = `<h3>${device.device_name}</h3><p style="margin-top:20px; color:var(--text-muted)">State is automated or read-only from floorplan view.</p>`;
    }

    // Modal Navigation Setup
    const prevBtn = document.getElementById('modal-prev');
    const nextBtn = document.getElementById('modal-next');

    // Clear previous event listeners by cloning
    const newPrevBtn = prevBtn.cloneNode(true);
    const newNextBtn = nextBtn.cloneNode(true);
    prevBtn.parentNode.replaceChild(newPrevBtn, prevBtn);
    nextBtn.parentNode.replaceChild(newNextBtn, nextBtn);

    const devices = latestDeviceData.length > 0 ? latestDeviceData : getMockData();
    const currentIndex = devices.findIndex(d => d.device_id === deviceId);

    newPrevBtn.addEventListener('click', () => {
        let prevIndex = currentIndex - 1;
        if (prevIndex < 0) prevIndex = devices.length - 1;
        openControlModal(devices[prevIndex].device_id);
    });

    newNextBtn.addEventListener('click', () => {
        let nextIndex = currentIndex + 1;
        if (nextIndex >= devices.length) nextIndex = 0;
        openControlModal(devices[nextIndex].device_id);
    });

    document.getElementById('control-modal').classList.remove('hidden');
}

// Modal: Custom Light Drag Slider
function initLightDragControl(device) {
    const container = document.getElementById('light-drag-area');
    const fill = document.getElementById('light-fill');
    const statusTxt = document.getElementById('modal-light-status');
    const icon = document.querySelector('.ios-slider-icon');

    // Set initial value
    let currentVal = device.state === 'ON' ? device.brightness : 0;

    const updateUI = (val) => {
        fill.style.height = `${val}%`;
        statusTxt.textContent = val === 0 ? 'Off' : `${Math.round(val)}%`;
        icon.style.color = val > 0 ? 'var(--muji-dark-wood)' : 'rgba(255,255,255,0.9)';

        // Add dynamic glow scaling with brightness
        if (val > 0) {
            const glowIntensity = val / 100;
            container.style.boxShadow = `inset 0 2px 10px rgba(0, 0, 0, 0.02), 0 0 ${glowIntensity * 40}px rgba(235, 178, 93, ${glowIntensity * 0.6})`;
        } else {
            container.style.boxShadow = `inset 0 2px 10px rgba(0, 0, 0, 0.02)`;
        }
    };
    updateUI(currentVal);

    // Interaction Login
    let isDragging = false;

    const handleDrag = (e) => {
        if (!isDragging) return;
        // prevent default scrolling
        e.preventDefault();

        const rect = container.getBoundingClientRect();
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const yPosInContainer = clientY - rect.top;

        // Calculate percentage from bottom
        let percentage = 100 - ((yPosInContainer / rect.height) * 100);
        percentage = Math.max(0, Math.min(100, percentage));

        updateUI(percentage);

        // Debounce actual AWS command slightly or send live
        sendCommand(device.device_id, {
            state: percentage > 0 ? 'ON' : 'OFF',
            brightness: Math.round(percentage)
        });
    };

    container.addEventListener('mousedown', (e) => { isDragging = true; handleDrag(e); });
    document.addEventListener('mousemove', handleDrag);
    document.addEventListener('mouseup', () => { isDragging = false; });

    // Touch support for Mobile App feel
    container.addEventListener('touchstart', (e) => { isDragging = true; handleDrag(e); }, { passive: false });
    document.addEventListener('touchmove', handleDrag, { passive: false });
    document.addEventListener('touchend', () => { isDragging = false; });
}

// Modal: Speaker Vertical Volume Slider
function initSpeakerSlider(device) {
    const rangeInput = document.getElementById('speaker-vol-range');
    const statusTxt = document.getElementById('modal-speaker-status');
    const playBtn = document.getElementById('speaker-play-btn');

    let isPlaying = device.playing || false;
    let currentVol = device.volume || 50;

    rangeInput.value = currentVol;
    statusTxt.textContent = isPlaying ? `Playing at ${currentVol}%` : 'Paused';
    playBtn.textContent = isPlaying ? 'Pause' : 'Play';
    if (isPlaying) playBtn.classList.add('active');

    rangeInput.addEventListener('input', (e) => {
        currentVol = parseInt(e.target.value);
        statusTxt.textContent = isPlaying ? `Playing at ${currentVol}%` : `Volume: ${currentVol}%`;
        sendCommand(device.device_id, { volume: currentVol });
    });

    playBtn.addEventListener('click', () => {
        isPlaying = !isPlaying;
        statusTxt.textContent = isPlaying ? `Playing at ${currentVol}%` : 'Paused';
        playBtn.textContent = isPlaying ? 'Pause' : 'Play';
        if (isPlaying) playBtn.classList.add('active');
        else playBtn.classList.remove('active');
        sendCommand(device.device_id, { playing: isPlaying });
    });
}

// Modal: AC Gamepad Pad Control
function initACPadControl(device) {
    const tempEl = document.getElementById('ac-pad-temp');
    const statusTxt = document.getElementById('modal-ac-status');
    const padLabel = document.getElementById('ac-pad-label');
    const bigPad = document.getElementById('ac-big-pad');
    const minusBtn = document.getElementById('ac-pad-minus');
    const plusBtn = document.getElementById('ac-pad-plus');

    let isActive = device.state === 'COOLING';
    let currentTemp = device.target_temp || 24;

    const updateUI = () => {
        tempEl.textContent = currentTemp;
        statusTxt.textContent = isActive ? `Cooling to ${currentTemp}°C` : 'Off';
        padLabel.textContent = isActive ? 'ON' : 'OFF';
        if (isActive) {
            padLabel.classList.add('on');
            tempEl.style.color = 'var(--muji-dark-wood)';
        } else {
            padLabel.classList.remove('on');
            tempEl.style.color = 'var(--text-muted)';
        }
    };
    updateUI();

    bigPad.addEventListener('click', () => {
        isActive = !isActive;
        updateUI();
        sendCommand(device.device_id, { state: isActive ? 'COOLING' : 'OFF' });
    });

    minusBtn.addEventListener('click', () => {
        if (currentTemp > 16) {
            currentTemp--;
            updateUI();
            sendCommand(device.device_id, { target_temp: currentTemp });
        }
    });

    plusBtn.addEventListener('click', () => {
        if (currentTemp < 30) {
            currentTemp++;
            updateUI();
            sendCommand(device.device_id, { target_temp: currentTemp });
        }
    });
}


// ==========================================
// View 2: Dashboard Grid Processing
// ==========================================
function renderDashboard(devices) {
    const container = document.getElementById('dashboard-grid-container');
    container.innerHTML = '';

    devices.forEach(device => {
        let templateId = 'card-template-sensor'; // default fallback

        if (device.type === 'temperature') templateId = 'card-template-sensor';
        if (device.type === 'lock') templateId = 'card-template-lock';
        if (device.type === 'light') templateId = 'card-template-light';
        if (device.type === 'ac') templateId = 'card-template-ac';
        if (device.type === 'speaker') templateId = 'card-template-speaker';

        const tmpl = document.getElementById(templateId);
        if (!tmpl) return;

        const clone = tmpl.content.cloneNode(true);
        populateCardData(clone, device);
        container.appendChild(clone);
    });
}

function populateCardData(clone, device) {
    // Shared elements
    const h3 = clone.querySelector('h3');
    const statusTxt = clone.querySelector('.status-text');
    const toggle = clone.querySelector('.device-toggle');
    const icon = clone.querySelector('.card-header i:first-child');
    if (h3) h3.textContent = device.device_name;

    // Type Specific Logics
    if (device.type === 'temperature') {
        clone.querySelector('.temp-val').textContent = device.temperature_celsius;
        clone.querySelector('.hum-val').textContent = device.humidity_percent;
        icon.classList.add('active');
    }
    else if (device.type === 'lock') {
        if (toggle) toggle.checked = device.locked;
        statusTxt.textContent = device.locked ? 'Locked securely' : 'Unlocked!';
        statusTxt.style.color = device.locked ? 'var(--text-muted)' : 'var(--accent-on)';
        icon.className = device.locked ? 'fas fa-lock active' : 'fas fa-lock-open active';

        if (toggle) toggle.addEventListener('change', (e) => {
            sendCommand(device.device_id, { locked: e.target.checked });
        });
    }
    else if (device.type === 'light') {
        const isOn = device.state === 'ON';
        if (toggle) toggle.checked = isOn;
        statusTxt.textContent = isOn ? `${device.brightness}% Brightness` : 'Off';
        if (isOn) icon.classList.add('active');

        const slider = clone.querySelector('.device-slider');
        if (slider) {
            slider.value = device.brightness;
            slider.disabled = !isOn;
            slider.addEventListener('change', (e) => {
                sendCommand(device.device_id, { brightness: parseInt(e.target.value) });
            });
        }
        if (toggle) toggle.addEventListener('change', (e) => {
            sendCommand(device.device_id, { state: e.target.checked ? 'ON' : 'OFF' });
        });
    }
    else if (device.type === 'ac') {
        const isOn = device.state === 'COOLING';
        if (toggle) toggle.checked = isOn;
        statusTxt.textContent = isOn ? 'Cooling to ' + device.target_temp + '°C' : 'Off';
        if (isOn) icon.classList.add('active');

        // Standard dashboard steppers (Since dial is in modal)
        clone.querySelector('.stepper-value').textContent = device.target_temp;
        clone.querySelector('.minus').addEventListener('click', () => {
            if (!isOn) return;
            sendCommand(device.device_id, { target_temp: device.target_temp - 1 });
        });
        clone.querySelector('.plus').addEventListener('click', () => {
            if (!isOn) return;
            sendCommand(device.device_id, { target_temp: device.target_temp + 1 });
        });

        if (toggle) toggle.addEventListener('change', (e) => {
            sendCommand(device.device_id, { state: e.target.checked ? 'COOLING' : 'OFF' });
        });
    }
    else if (device.type === 'speaker') {
        const isPlaying = device.playing;
        if (toggle) toggle.checked = isPlaying;
        statusTxt.textContent = isPlaying ? `Playing music at ${device.volume}%` : 'Paused';
        if (isPlaying) icon.classList.add('active');

        const slider = clone.querySelector('.device-slider');
        if (slider) {
            slider.value = device.volume;
            slider.addEventListener('change', (e) => {
                sendCommand(device.device_id, { volume: parseInt(e.target.value) });
            });
        }
        if (toggle) toggle.addEventListener('change', (e) => {
            sendCommand(device.device_id, { playing: e.target.checked });
        });
    }
}


// ==========================================
// Sensor Modal (Live Temperature & Humidity)
// ==========================================
let sensorModalInterval = null;

function initSensorModal(device) {
    // Clear any previous interval from a past modal open
    if (sensorModalInterval) {
        clearInterval(sensorModalInterval);
        sensorModalInterval = null;
    }

    document.getElementById('modal-sensor-title').textContent = device.device_name;
    const tempEl = document.getElementById('modal-sensor-temp');
    const humEl = document.getElementById('modal-sensor-hum');
    const statusEl = document.getElementById('modal-sensor-status');

    // Display initial data from the device object passed in
    tempEl.textContent = device.temperature_celsius || '--';
    humEl.textContent = device.humidity_percent || '--';
    statusEl.textContent = `Online · ${new Date().toLocaleTimeString()}`;

    // Fetch live data from API every 10 seconds
    const fetchLiveReadings = async () => {
        try {
            if (USE_LIVE_API && API_GATEWAY_URL !== "YOUR_API_GATEWAY_ENDPOINT_HERE") {
                const response = await fetch(API_GATEWAY_URL);
                if (!response.ok) throw new Error(`API ${response.status}`);
                const items = JSON.parse(await response.text());
                const liveDevice = items.find(d => d.device_id === device.device_id);
                if (liveDevice) {
                    tempEl.textContent = liveDevice.temperature_celsius || '--';
                    humEl.textContent = liveDevice.humidity_percent || '--';
                    statusEl.textContent = `Online · ${new Date().toLocaleTimeString()}`;
                }
            }
        } catch (e) {
            console.error('Sensor modal fetch error:', e);
            statusEl.textContent = `Offline · ${new Date().toLocaleTimeString()}`;
        }
    };

    // Refresh every 10 seconds (matches the Python simulator cycle)
    sensorModalInterval = setInterval(fetchLiveReadings, 10000);

    // Clean up interval on modal close
    const closeBtn = document.getElementById('close-modal');
    closeBtn.onclick = () => {
        if (sensorModalInterval) { clearInterval(sensorModalInterval); sensorModalInterval = null; }
        document.getElementById('control-modal').classList.add('hidden');
    };
}

// ==========================================
// Mock Data Engine (Static fallback only)
// Used when USE_LIVE_API is false or API is
// unreachable. Real data comes from the
// device_simulator.py → IoT Core → DynamoDB
// → Lambda → API Gateway pipeline.
// ==========================================
function getMockData() {
    return [
        {
            device_id: "dev-001", device_name: "Living Room Sensor", type: "temperature",
            temperature_celsius: 24.5, humidity_percent: 52.0, status: "online"
        },
        {
            device_id: "dev-002", device_name: "Front Door Lock", type: "lock",
            locked: true, status: "online"
        },
        {
            device_id: "dev-003", device_name: "Kitchen Lights", type: "light",
            state: "ON", brightness: 75, status: "online"
        },
        {
            device_id: "dev-004", device_name: "Air Conditioner", type: "ac",
            state: "COOLING", target_temp: 22, current_temp: 24, current_humidity: 50, status: "online"
        },
        {
            device_id: "dev-005", device_name: "Speaker", type: "speaker",
            playing: false, volume: 40, status: "online"
        },
        {
            device_id: "dev-006", device_name: "Living Room", type: "temperature",
            temperature_celsius: 23.8, humidity_percent: 48.0, status: "online"
        }
    ];
}
