// mockApi.js - Simulates a backend using LocalStorage for the Hackathon Demo

const MOCK_DB_KEY = 'airlense_users';

function getDb() {
    const data = localStorage.getItem(MOCK_DB_KEY);
    return data ? JSON.parse(data) : {};
}

function setDb(data) {
    localStorage.setItem(MOCK_DB_KEY, JSON.stringify(data));
}

// Simulates network latency
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

window.MockBackend = {
    async register(username, password, healthTags = []) {
        await delay(500); // 500ms fake delay
        if (!username || !password) {
            throw new Error('Username and password are required.');
        }
        const db = getDb();
        if (db[username]) {
            throw new Error('User already exists. Please login.');
        }
        db[username] = { password, healthTags };
        setDb(db);
        return { success: true, message: 'Registration successful!' };
    },

    async login(username, password) {
        await delay(500); // 500ms fake delay
        if (!username || !password) {
            throw new Error('Username and password are required.');
        }
        const db = getDb();
        const user = db[username];
        if (!user || user.password !== password) {
            throw new Error('Invalid username or password.');
        }
        // Set a session token
        localStorage.setItem('airlense_session', username);
        return { success: true, message: 'Login successful!' };
    },

    logout() {
        localStorage.removeItem('airlense_session');
    },

    isLoggedIn() {
        return !!localStorage.getItem('airlense_session');
    },

    getCurrentUser() {
        const username = localStorage.getItem('airlense_session');
        if (!username) return null;
        const db = getDb();
        const user = db[username];
        if (!user) return null;
        return {
            username,
            healthTags: user.healthTags || []
        };
    }
};
