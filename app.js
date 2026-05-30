(function () {
    'use strict';

    // ── DOM refs ─────────────────────────────────────────────
    const $modal = document.getElementById('api-modal');
    const $apiAqInput = document.getElementById('api-key-aq');
    const $apiGeoInput = document.getElementById('api-key-geo');
    const $apiSaveBtn = document.getElementById('api-key-save');
    const $sidebar = document.getElementById('sidebar');
    const $viewToggle = document.getElementById('view-toggle');
    const $searchForm = document.getElementById('search-form');
    const $searchInput = document.getElementById('search-input');
    const $acList = document.getElementById('autocomplete-list');
    const $report = document.getElementById('report-section');
    const $placeholder = document.getElementById('placeholder-section');
    const $loading = document.getElementById('loading-overlay');

    const $reportLoc = document.getElementById('report-location');
    const $aqiBadge = document.getElementById('aqi-badge');
    const $aqiValue = document.getElementById('aqi-value');
    const $aqiCat = document.getElementById('aqi-category');
    const $healthText = document.getElementById('health-text');
    const $pollGrid = document.getElementById('pollutant-grid');

    const $btnHeatmap = document.getElementById('toggle-heatmap-btn');
    const $btnMap = document.getElementById('toggle-map-btn');
    const $btnTheme = document.getElementById('theme-toggle-btn');

    // ── Landing Page & Health Portal DOM refs (Moved to top to prevent temporal dead zone) ──
    const $enterBtn = document.getElementById('enter-app-btn');
    const $landingPage = document.getElementById('landing-page');
    const $loginTab = document.getElementById('login-tab');
    const $registerTab = document.getElementById('register-tab');
    const $landingSearch = document.getElementById('landing-search');
    const $healthOptionsContainer = document.getElementById('health-options-container');

    // ── Configuration ────────────────────────────────────────
    // To stop the popup from appearing on reload, paste your API keys right here:
    const HARDCODED_AQ_KEY = 'AIzaSyBzQE7I-SKbwpCmjd8zCEBtCFT9wMoiLT8';
    const HARDCODED_GEO_KEY = 'AIzaSyCwFgGVagJmCAeHImYG6zrodZ-31nYpXdM';
    const HARDCODED_PLACES_KEY = 'AIzaSyDODhUdkeCcHNtra8kTqfK4wW5lXtgKSO0';

    let GOOGLE_AQ_KEY = HARDCODED_AQ_KEY || localStorage.getItem('airlense_aq_key');
    let GOOGLE_GEO_KEY = HARDCODED_GEO_KEY || localStorage.getItem('airlense_geo_key');
    let GOOGLE_PLACES_KEY = HARDCODED_PLACES_KEY;
    let map = null;
    let heatLayer = null;
    let aqiGridGroup = null;
    let isHeatmapVisible = true;
    let marker = null;
    let isDarkMode = true;
    let baseLayer = null;

    // ── Constants & Helpers ──────────────────────────────────
    const DEFAULT_CENTER = [20.5937, 78.9629];
    const OPEN_METEO_AQ_API = 'https://air-quality-api.open-meteo.com/v1/air-quality';

    function aqiColor(aqi) {
        if (aqi == null) return { bg: '#555', txt: '#fff' };
        if (aqi <= 50) return { bg: '#00df00', txt: '#000' };
        if (aqi <= 100) return { bg: '#ffff00', txt: '#000' };
        if (aqi <= 150) return { bg: '#ff7e00', txt: '#000' };
        if (aqi <= 200) return { bg: '#ff0000', txt: '#fff' };
        if (aqi <= 300) return { bg: '#8f3f97', txt: '#fff' };
        return { bg: '#7e0023', txt: '#fff' };
    }

    // ── Boot Sequence ────────────────────────────────────────
    if (!GOOGLE_AQ_KEY || !GOOGLE_GEO_KEY) {
        $modal.classList.remove('hidden');
    } else {
        $modal.classList.add('hidden');
        initApp();
    }

    $apiSaveBtn.addEventListener('click', () => {
        const keyAq = $apiAqInput.value.trim();
        const keyGeo = $apiGeoInput.value.trim();
        if (keyAq.length > 20 && keyGeo.length > 20) {
            localStorage.setItem('airlense_aq_key', keyAq);
            localStorage.setItem('airlense_geo_key', keyGeo);
            GOOGLE_AQ_KEY = keyAq;
            GOOGLE_GEO_KEY = keyGeo;
            $modal.classList.add('hidden');
            initApp();
        } else {
            alert("Please enter valid Google API keys.");
        }
    });

    // ── Core Application ─────────────────────────────────────
    function initApp() {
        $sidebar.classList.remove('hidden');
        $viewToggle.classList.remove('hidden');

        map = L.map('map', { center: DEFAULT_CENTER, zoom: 4, zoomControl: false, attributionControl: false });
        baseLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png').addTo(map);
        L.control.zoom({ position: 'bottomleft' }).addTo(map);

        heatLayer = L.tileLayer(`https://airquality.googleapis.com/v1/mapTypes/UAQI_RED_GREEN/heatmapTiles/{z}/{x}/{y}?key=${GOOGLE_AQ_KEY}`, {
            maxZoom: 16, opacity: 0.9
        }).addTo(map);

        aqiGridGroup = L.layerGroup().addTo(map);
        setupEventListeners();
        updateGridNumbers();

        // Boot-time active session validation and recovery
        if (window.MockBackend.isLoggedIn()) {
            if ($landingPage) $landingPage.style.display = 'none';
            updateUserProfileUI();
        }
    }

    function setupEventListeners() {
        $btnHeatmap.addEventListener('click', () => {
            if (isHeatmapVisible) return;
            isHeatmapVisible = true;
            $btnHeatmap.classList.add('active');
            $btnMap.classList.remove('active');
            map.addLayer(heatLayer);
            map.addLayer(aqiGridGroup);
            updateGridNumbers();
        });

        $btnMap.addEventListener('click', () => {
            if (!isHeatmapVisible) return;
            isHeatmapVisible = false;
            $btnMap.classList.add('active');
            $btnHeatmap.classList.remove('active');
            map.removeLayer(heatLayer);
            map.removeLayer(aqiGridGroup);
        });

        $btnTheme.addEventListener('click', () => {
            isDarkMode = !isDarkMode;
            if (isDarkMode) {
                $btnTheme.textContent = 'Light';
                baseLayer.setUrl('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png');
            } else {
                $btnTheme.textContent = 'Dark';
                baseLayer.setUrl('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png');
            }
        });

        let debounceTimer;
        map.on('moveend', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(updateGridNumbers, 500);
        });

        $searchInput.addEventListener('input', () => {
            const q = $searchInput.value.trim();
            if (q.length < 3) return;
            fetchGeocodeOptions(q);
        });

        $searchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            performLocationAction($searchInput.value.trim());
        });

        // Toggle active profile shield states
        document.querySelectorAll('.health-pill-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                btn.classList.toggle('active');
            });
        });

        // Sidebar Logout button event handler
        const $logoutBtn = document.getElementById('logout-btn');
        if ($logoutBtn) {
            $logoutBtn.addEventListener('click', () => {
                window.MockBackend.logout();
                updateUserProfileUI();
                
                // Hide personalized advisory card
                const $personalAdvisory = document.getElementById('personalized-advisory');
                if ($personalAdvisory) $personalAdvisory.classList.add('hidden');
                
                // Clear login inputs
                const $userField = document.getElementById('auth-username');
                const $passField = document.getElementById('auth-password');
                const $msgField = document.getElementById('auth-message');
                if ($userField) $userField.value = '';
                if ($passField) $passField.value = '';
                if ($msgField) $msgField.textContent = '';
                document.querySelectorAll('.health-pill-btn').forEach(btn => btn.classList.remove('active'));
                
                // Bring back landing screen smoothly
                if ($landingPage) {
                    $landingPage.style.display = 'flex';
                    $landingPage.style.opacity = '1';
                    $landingPage.style.transform = 'scale(1)';
                }
            });
        }
    }

    async function fetchGeocodeOptions(query) {
        try {
            let res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${GOOGLE_GEO_KEY}`);
            let data = await res.json();
            if (data.status === 'OK') {
                showAutocomplete(data.results);
            } else {
                console.warn('Google Geocode API Error:', data.status, 'Falling back to OpenStreetMap...');
                let osmRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`);
                let osmData = await osmRes.json();
                if (osmData && osmData.length > 0) {
                    const mappedResults = osmData.map(item => ({
                        formatted_address: item.display_name,
                        geometry: { location: { lat: parseFloat(item.lat), lng: parseFloat(item.lon) } }
                    }));
                    showAutocomplete(mappedResults);
                }
            }
        } catch (err) { console.error(err); }
    }

    function showAutocomplete(results) {
        $acList.innerHTML = '';
        results.slice(0, 5).forEach(r => {
            const li = document.createElement('li');
            li.textContent = r.formatted_address;
            li.addEventListener('click', () => {
                $searchInput.value = r.formatted_address;
                moveToAndFetch(r.geometry.location.lat, r.geometry.location.lng, r.formatted_address);
                $acList.classList.remove('visible');
            });
            $acList.appendChild(li);
        });
        $acList.classList.add('visible');
    }

    async function performLocationAction(query) {
        if (!query) return;
        showLoading();
        try {
            const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${GOOGLE_GEO_KEY}`);
            const data = await res.json();
            if (data.status === 'OK') {
                const r = data.results[0];
                moveToAndFetch(r.geometry.location.lat, r.geometry.location.lng, r.formatted_address);
            } else {
                console.warn('Google Search Failed, using fallback OpenStreetMap...', data.status);
                let osmRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
                let osmData = await osmRes.json();
                if (osmData && osmData.length > 0) {
                    const r = osmData[0];
                    moveToAndFetch(parseFloat(r.lat), parseFloat(r.lon), r.display_name);
                } else {
                    alert(`Location Search Failed\nCould not find location using Google or OpenStreetMap.`);
                }
            }
        } catch (err) {
            console.error(err);
            alert(`Network error during search: ${err.message}`);
        }
        hideLoading();
    }

    function moveToAndFetch(lat, lng, address) {
        if (marker) map.removeLayer(marker);
        marker = L.marker([lat, lng]).addTo(map).bindPopup(`<strong>${address}</strong>`).openPopup();
        map.flyTo([lat, lng], 13);
        fetchGoogleAQI(lat, lng, address);
    }

    async function fetchGoogleAQI(lat, lng, label) {
        const url = `https://airquality.googleapis.com/v1/currentConditions:lookup?key=${GOOGLE_AQ_KEY}`;
        const body = { location: { latitude: lat, longitude: lng }, extraComputations: ["HEALTH_RECOMMENDATIONS", "POLLUTANT_CONCENTRATION"], languageCode: "en" };
        try {
            const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
            const data = await res.json();
            
            if (res.ok && data.indexes) {
                renderReport(data, label);
            } else {
                console.warn('Google AQI Failed, falling back to Open-Meteo...');
                const omUrl = `${OPEN_METEO_AQ_API}?latitude=${lat}&longitude=${lng}&current=us_aqi,pm10,pm2_5`;
                const omRes = await fetch(omUrl);
                const omData = await omRes.json();
                
                const aqiVal = omData.current?.us_aqi;
                let cat = 'Good';
                let healthRec = 'Air quality is considered satisfactory, and air pollution poses little or no risk.';
                
                if (aqiVal > 50) { cat = 'Moderate'; healthRec = 'Air quality is acceptable. However, unusually sensitive people should consider reducing outdoor exertion.'; }
                if (aqiVal > 100) { cat = 'Unhealthy for Sensitive Groups'; healthRec = 'Members of sensitive groups may experience health effects. The general public is less likely to be affected.'; }
                if (aqiVal > 150) { cat = 'Unhealthy'; healthRec = 'Some members of the general public may experience health effects; members of sensitive groups may experience more serious health effects.'; }
                if (aqiVal > 200) { cat = 'Very Unhealthy'; healthRec = 'Health alert: The risk of health effects is increased for everyone. Avoid prolonged outdoor exertion.'; }
                if (aqiVal > 300) { cat = 'Hazardous'; healthRec = 'Health warning of emergency conditions: everyone is more likely to be affected. Remain indoors.'; }

                renderReport({
                    indexes: [{ code: 'usa_epa', aqi: Math.round(aqiVal), category: cat }],
                    healthRecommendations: { generalPopulation: healthRec }
                }, label);
            }
        } catch (err) { console.error(err); }
    }

    function getPersonalizedAdvice(tag, aqi, city) {
        const place = city ? ` in ${city}` : '';
        if (aqi <= 50) {
            switch (tag) {
                case 'asthma': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#c084fc; display:inline-block; vertical-align:middle;"><path d="M12.8 18a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5h-9m9 0h6m-12.2-5a2.5 2.5 0 1 1-2.5-2.5m2.5 2.5h13.4m-4.6-5a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5H2"/></svg>', text: `<strong>Asthma Shield${place}:</strong> Safe to open windows and ventilate indoors.` };
                case 'runner': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#ff7e00; display:inline-block; vertical-align:middle;"><path d="M18 8h-4.5l-2-3H8v3h2.5l2 3h-3.5l-2.5 4H4v3h4.5l2-3.5H15l2 3.5h4.5v-3h-2.5l-2.5-4h3.5v-3z"/><circle cx="15" cy="3" r="1.5"/></svg>', text: `<strong>Runner Advisory${place}:</strong> Perfect outdoor training conditions!` };
                case 'children': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#38bdf8; display:inline-block; vertical-align:middle;"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>', text: `<strong>Child Safety${place}:</strong> No risk. Excellent for outdoor play.` };
                case 'elderly': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#34d399; display:inline-block; vertical-align:middle;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>', text: `<strong>Senior Watch${place}:</strong> Healthy air. Great for a brisk walk.` };
            }
        } else if (aqi <= 100) {
            switch (tag) {
                case 'asthma': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#c084fc; display:inline-block; vertical-align:middle;"><path d="M12.8 18a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5h-9m9 0h6m-12.2-5a2.5 2.5 0 1 1-2.5-2.5m2.5 2.5h13.4m-4.6-5a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5H2"/></svg>', text: `<strong>Asthma Shield${place}:</strong> Moderate levels. Sensitive individuals should monitor symptoms.` };
                case 'runner': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#ff7e00; display:inline-block; vertical-align:middle;"><path d="M18 8h-4.5l-2-3H8v3h2.5l2 3h-3.5l-2.5 4H4v3h4.5l2-3.5H15l2 3.5h4.5v-3h-2.5l-2.5-4h3.5v-3z"/><circle cx="15" cy="3" r="1.5"/></svg>', text: `<strong>Runner Advisory${place}:</strong> Good conditions, but monitor throat irritation on long runs.` };
                case 'children': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#38bdf8; display:inline-block; vertical-align:middle;"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>', text: `<strong>Child Safety${place}:</strong> Safe, but monitor children for coughs or congestion.` };
                case 'elderly': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#34d399; display:inline-block; vertical-align:middle;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>', text: `<strong>Senior Watch${place}:</strong> Safe, but keep an eye on cardiovascular fatigue.` };
            }
        } else if (aqi <= 150) {
            switch (tag) {
                case 'asthma': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#c084fc; display:inline-block; vertical-align:middle;"><path d="M12.8 18a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5h-9m9 0h6m-12.2-5a2.5 2.5 0 1 1-2.5-2.5m2.5 2.5h13.4m-4.6-5a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5H2"/></svg>', text: `<strong>Asthma Shield${place}:</strong> WARNING: High risk! Limit outdoor activity. Carry your inhaler.` };
                case 'runner': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#ff7e00; display:inline-block; vertical-align:middle;"><path d="M18 8h-4.5l-2-3H8v3h2.5l2 3h-3.5l-2.5 4H4v3h4.5l2-3.5H15l2 3.5h4.5v-3h-2.5l-2.5-4h3.5v-3z"/><circle cx="15" cy="3" r="1.5"/></svg>', text: `<strong>Runner Advisory${place}:</strong> WARNING: Sub-optimal air. Avoid high-intensity cardio. Run indoors.` };
                case 'children': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#38bdf8; display:inline-block; vertical-align:middle;"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>', text: `<strong>Child Safety${place}:</strong> WARNING: Children should limit prolonged outdoor exertion.` };
                case 'elderly': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#34d399; display:inline-block; vertical-align:middle;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>', text: `<strong>Senior Watch${place}:</strong> WARNING: Limit prolonged outdoor walking. Rest often.` };
            }
        } else {
            switch (tag) {
                case 'asthma': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#c084fc; display:inline-block; vertical-align:middle;"><path d="M12.8 18a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5h-9m9 0h6m-12.2-5a2.5 2.5 0 1 1-2.5-2.5m2.5 2.5h13.4m-4.6-5a2.5 2.5 0 1 0-2.5-2.5m2.5 2.5H2"/></svg>', text: `<strong>Asthma Shield${place}:</strong> CRITICAL: Avoid outdoor exposure. Stay in an air-conditioned room.` };
                case 'runner': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#ff7e00; display:inline-block; vertical-align:middle;"><path d="M18 8h-4.5l-2-3H8v3h2.5l2 3h-3.5l-2.5 4H4v3h4.5l2-3.5H15l2 3.5h4.5v-3h-2.5l-2.5-4h3.5v-3z"/><circle cx="15" cy="3" r="1.5"/></svg>', text: `<strong>Runner Advisory${place}:</strong> DANGER: High exposure risk. Do NOT run outdoors.` };
                case 'children': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#38bdf8; display:inline-block; vertical-align:middle;"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>', text: `<strong>Child Safety${place}:</strong> DANGER: Keep children indoors with active air filtration.` };
                case 'elderly': return { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px; height:16px; color:#34d399; display:inline-block; vertical-align:middle;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>', text: `<strong>Senior Watch${place}:</strong> DANGER: Stay indoors. Elevated risk of breathing stress.` };
            }
        }
        return null;
    }

    function updateUserProfileUI() {
        const user = window.MockBackend.getCurrentUser();
        const $profileBadge = document.getElementById('user-profile-badge');
        const $profileName = document.getElementById('user-profile-name');
        const $tagsContainer = document.getElementById('user-tags');
        
        if (user && $profileBadge && $profileName && $tagsContainer) {
            $profileName.textContent = user.username;
            $tagsContainer.innerHTML = '';
            
            const tagEmojiMap = {
                runner: 'Runner',
                asthma: 'Asthma',
                children: 'Child',
                elderly: 'Senior'
            };
            
            user.healthTags.forEach(tag => {
                const span = document.createElement('span');
                span.className = `user-tag-pill ${tag}`;
                span.textContent = tagEmojiMap[tag] || tag;
                $tagsContainer.appendChild(span);
            });
            
            $profileBadge.classList.remove('hidden');
        } else if ($profileBadge) {
            $profileBadge.classList.add('hidden');
        }
    }

    function renderReport(data, label) {
        $report.classList.remove('hidden');
        $placeholder.classList.add('hidden');
        $reportLoc.textContent = label;
        const usIndex = data.indexes?.find(i => i.code === 'usa_epa') || data.indexes?.[0];
        const aqi = usIndex?.aqi || 0;
        $aqiValue.textContent = usIndex?.aqi || '—';
        $aqiCat.textContent = usIndex?.category || '—';
        const col = aqiColor(usIndex?.aqi);
        $aqiBadge.style.background = col.bg;
        $aqiBadge.style.color = col.txt;
        $healthText.textContent = data.healthRecommendations?.generalPopulation || 'No advisory.';

        // Render Personal Health Shield Advisory
        const activeUser = window.MockBackend.getCurrentUser();
        const $personalAdvisory = document.getElementById('personalized-advisory');
        const $personalContent = document.getElementById('personalized-advisory-content');
        const cityName = label ? label.split(',')[0].trim() : '';
        
        if (activeUser && $personalAdvisory && $personalContent) {
            $personalContent.innerHTML = '';
            if (activeUser.healthTags && activeUser.healthTags.length > 0) {
                activeUser.healthTags.forEach(tag => {
                    const advice = getPersonalizedAdvice(tag, aqi, cityName);
                    if (advice) {
                        const item = document.createElement('div');
                        item.className = 'adv-item';
                        item.innerHTML = `
                            <span class="adv-icon">${advice.icon}</span>
                            <span class="adv-text">${advice.text}</span>
                        `;
                        $personalContent.appendChild(item);
                    }
                });
                $personalAdvisory.classList.remove('hidden');
            } else {
                $personalContent.innerHTML = `
                    <div class="adv-item">
                        <span class="adv-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px; color: #60a5fa;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
                        <span class="adv-text">No active health profiles selected. Update your profile during registration for tailored recommendations.</span>
                    </div>
                `;
                $personalAdvisory.classList.remove('hidden');
            }
        } else if ($personalAdvisory) {
            $personalAdvisory.classList.add('hidden');
        }
    }

    let gridController = null;
    async function updateGridNumbers() {
        if (!isHeatmapVisible) return;

        if (gridController) gridController.abort();
        gridController = new AbortController();
        const signal = gridController.signal;

        const bounds = map.getBounds();
        const API_GRID = 3;
        const latStep = (bounds.getNorth() - bounds.getSouth()) / API_GRID;
        const lngStep = (bounds.getEast() - bounds.getWest()) / API_GRID;

        const points = [];
        for (let i = 0; i <= API_GRID; i++) {
            for (let j = 0; j <= API_GRID; j++) {
                points.push({
                    lat: bounds.getSouth() + i * latStep,
                    lng: bounds.getWest() + j * lngStep,
                });
            }
        }

        const labelData = [];
        try {
            const promises = points.map(async (pt) => {
                const url = `${OPEN_METEO_AQ_API}?latitude=${pt.lat.toFixed(4)}&longitude=${pt.lng.toFixed(4)}&current=us_aqi`;
                const res = await fetch(url, { signal });
                if (!res.ok) return;
                const d = await res.json();
                const aqi = d.current?.us_aqi;
                if (aqi != null) {
                    labelData.push({ lat: pt.lat, lng: pt.lng, aqi: Math.round(aqi) });
                }
            });
            await Promise.all(promises);
        } catch (e) {
            if (e.name === 'AbortError') return;
            console.warn('Grid localized fetches failed (OM)');
        }

        if (!isHeatmapVisible) return;
        aqiGridGroup.clearLayers();

        labelData.forEach(lbl => {
            const col = aqiColor(lbl.aqi).bg;
            const txt = aqiColor(lbl.aqi).txt;
            
            // Synthesize our own visual heatmap layer using overlapping CSS radial gradients
            const auraIcon = L.divIcon({
                className: 'aqi-heat-aura',
                html: `<div style="width: 250px; height: 250px; border-radius: 50%; background: radial-gradient(circle, ${col}66 0%, ${col}22 40%, transparent 70%); pointer-events: none;"></div>`,
                iconSize: [250, 250],
                iconAnchor: [125, 125]
            });
            L.marker([lbl.lat, lbl.lng], { icon: auraIcon, interactive: false }).addTo(aqiGridGroup);

            const icon = L.divIcon({
                className: 'aqi-number-marker',
                html: `
                    <div class="aqi-number-label" style="color: #ffffff; background: rgba(15, 17, 23, 0.75);">
                        <span class="lbl-dot" style="background-color:${col}; color:${col};"></span>
                        ${lbl.aqi} <span class="lbl-txt" style="color: #ffffff;">AQI</span>
                    </div>
                `,
                iconSize: [80, 30],
                iconAnchor: [40, 15]
            });
            L.marker([lbl.lat, lbl.lng], { icon, interactive: false }).addTo(aqiGridGroup);
        });
    }

    function showLoading() { $loading.classList.remove('hidden'); }
    function hideLoading() { $loading.classList.add('hidden'); }

    // ── Landing Page & Auth Logic ───────────────────────
    // Event listeners for login / register tab selection toggling
    if ($loginTab && $registerTab) {
        $loginTab.addEventListener('click', () => {
            $loginTab.classList.add('active'); 
            $registerTab.classList.remove('active');
            if ($healthOptionsContainer) $healthOptionsContainer.classList.add('hidden');
        });
        $registerTab.addEventListener('click', () => {
            $registerTab.classList.add('active'); 
            $loginTab.classList.remove('active');
            if ($healthOptionsContainer) $healthOptionsContainer.classList.remove('hidden');
        });
    }

    if ($enterBtn && $landingPage) {
        $enterBtn.addEventListener('click', async () => {
            const dest = $landingSearch.value.trim();
            const user = document.getElementById('auth-username').value.trim();
            const pass = document.getElementById('auth-password').value.trim();
            const msgEl = document.getElementById('auth-message');
            const isLogin = $loginTab.classList.contains('active');

            // Check auth
            if (!user || !pass) {
                msgEl.style.color = '#ff4d4d';
                msgEl.textContent = 'Please enter both username and password.';
                return;
            }

            try {
                $enterBtn.disabled = true;
                $enterBtn.textContent = 'Verifying...';

                if (isLogin) {
                    await window.MockBackend.login(user, pass);
                } else {
                    const healthTags = Array.from(document.querySelectorAll('.health-pill-btn.active'))
                                            .map(btn => btn.dataset.tag);
                    await window.MockBackend.register(user, pass, healthTags);
                }

                msgEl.style.color = '#00df00';
                msgEl.textContent = 'Success!';

                // Update active user indicators in sidebar
                updateUserProfileUI();

                if (dest) $searchInput.value = dest;

                $landingPage.style.opacity = '0';
                $landingPage.style.transform = 'scale(1.05)';
                setTimeout(() => {
                    $landingPage.style.display = 'none';
                    if (map) map.invalidateSize();
                    if (dest) performLocationAction(dest);
                }, 1000);
            } catch (err) {
                msgEl.style.color = '#ff4d4d';
                msgEl.textContent = err.message;
            } finally {
                $enterBtn.disabled = false;
                $enterBtn.textContent = 'Start Exploring';
            }
        });
    }

})();