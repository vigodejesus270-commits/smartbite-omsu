// =========================================================================
// OPTIONAL CLOUD CONFIG (SUPABASE):
// Paste your Supabase Project URL and Anon Key below to enable multi-device
// real-time database sync across OMSU users on Vercel.
// Leave empty to use browser storage for local/single-device testing.
// =========================================================================
const SUPABASE_URL = "";
const SUPABASE_ANON_KEY = "";

const useCloud = SUPABASE_URL.startsWith("http") && SUPABASE_ANON_KEY.length > 10;
const sb = useCloud ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

// Single Default Staff Account (OMSU - Mamburao Campus Canteen)
// Students, faculty, and teachers create their own accounts via Sign Up.
const INITIAL_STAFF_ACCOUNT = [
    {
        id: 1,
        full_name: "OMSU Canteen Staff",
        school_id: "STAFF-001",
        email: "canteen@omsu.edu.ph",
        password: "123456",
        role: "staff"
    }
];

const INITIAL_MENU = [
    { id: 1, name: "Chicken Adobo w/ Rice", price: 65, stock: 25, calories: 520, dietary_tags: "high-protein,budget,halal", category: "Rice Meals" },
    { id: 2, name: "Pork Sisig w/ Egg & Rice", price: 75, stock: 20, calories: 680, dietary_tags: "high-protein,filling", category: "Rice Meals" },
    { id: 3, name: "Ginisang Monggo w/ Rice", price: 45, stock: 30, calories: 380, dietary_tags: "vegetarian,budget,healthy", category: "Rice Meals" },
    { id: 4, name: "Pancit Bihon Guisado", price: 35, stock: 40, calories: 310, dietary_tags: "budget,light", category: "Snacks" },
    { id: 5, name: "Tuna Sandwich", price: 40, stock: 15, calories: 290, dietary_tags: "high-protein,light,halal", category: "Snacks" },
    { id: 6, name: "Fresh Calamansi Juice", price: 20, stock: 50, calories: 90, dietary_tags: "vegetarian,budget,halal,healthy", category: "Drinks" }
];

if (!localStorage.getItem("sb_users")) localStorage.setItem("sb_users", JSON.stringify(INITIAL_STAFF_ACCOUNT));
if (!localStorage.getItem("sb_menu")) localStorage.setItem("sb_menu", JSON.stringify(INITIAL_MENU));
if (!localStorage.getItem("sb_orders")) localStorage.setItem("sb_orders", JSON.stringify([]));

let currentUser = JSON.parse(localStorage.getItem("sb_session") || "null");
let menuCache = [];
let cart = [];
let selectedCategory = "All";
let menuSearchQuery = "";

// PWA Registration
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.getElementById('installBtn').classList.remove('hidden');
});
document.getElementById('installBtn')?.addEventListener('click', async () => {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt = null;
        document.getElementById('installBtn').classList.add('hidden');
    }
});

// ==================== DATA ABSTRACTION LAYER ====================
async function dbGetUsers() {
    if (useCloud) {
        const { data } = await sb.from('users').select('*');
        return data || [];
    }
    return JSON.parse(localStorage.getItem("sb_users"));
}

async function dbCreateUser(user) {
    if (useCloud) {
        const { data, error } = await sb.from('users').insert([user]).select().single();
        if (error) throw new Error(error.message);
        return data;
    }
    const users = await dbGetUsers();
    if (users.some(u => u.email.toLowerCase() === user.email.toLowerCase() || u.school_id.toLowerCase() === user.school_id.toLowerCase())) {
        throw new Error("Email or School ID is already registered.");
    }
    user.id = Date.now();
    users.push(user);
    localStorage.setItem("sb_users", JSON.stringify(users));
    return user;
}

async function dbGetMenu() {
    if (useCloud) {
        const { data } = await sb.from('menu_items').select('*').order('category');
        return data || [];
    }
    return JSON.parse(localStorage.getItem("sb_menu"));
}

async function dbUpdateStock(id, newStock) {
    if (useCloud) {
        await sb.from('menu_items').update({ stock: newStock }).eq('id', id);
        return;
    }
    const menu = await dbGetMenu();
    const item = menu.find(m => m.id == id);
    if (item) item.stock = newStock;
    localStorage.setItem("sb_menu", JSON.stringify(menu));
}

async function dbAddMenuItem(item) {
    if (useCloud) {
        await sb.from('menu_items').insert([item]);
        return;
    }
    const menu = await dbGetMenu();
    item.id = Date.now();
    menu.push(item);
    localStorage.setItem("sb_menu", JSON.stringify(menu));
}

async function dbGetOrders() {
    if (useCloud) {
        const { data } = await sb.from('orders').select('*').order('id', { ascending: false });
        return data || [];
    }
    return JSON.parse(localStorage.getItem("sb_orders"));
}

async function dbCreateOrder(order) {
    if (useCloud) {
        const { data, error } = await sb.from('orders').insert([order]).select().single();
        if (error) throw new Error(error.message);
        return data;
    }
    const orders = await dbGetOrders();
    order.id = orders.length + 101;
    order.created_at = new Date().toISOString();
    orders.unshift(order);
    localStorage.setItem("sb_orders", JSON.stringify(orders));
    return order;
}

async function dbUpdateOrderStatus(id, status) {
    if (useCloud) {
        await sb.from('orders').update({ status }).eq('id', id);
        return;
    }
    const orders = await dbGetOrders();
    const ord = orders.find(o => o.id == id);
    if (ord) ord.status = status;
    localStorage.setItem("sb_orders", JSON.stringify(orders));
}

// ==================== AUTH & NAVIGATION ====================
function initApp() {
    const openAuthBtn = document.getElementById('openAuthBtn');
    const userBadgeGroup = document.getElementById('userBadgeGroup');
    const switchToStaffBtn = document.getElementById('switchToStaffBtn');

    if (currentUser) {
        openAuthBtn.classList.add('hidden');
        userBadgeGroup.classList.remove('hidden');
        userBadgeGroup.classList.add('flex');
        document.getElementById('navUserLabel').innerText = `${currentUser.full_name} (${currentUser.school_id})`;
        document.getElementById('welcomeTitle').innerText = `Welcome back, ${currentUser.full_name}!`;
        document.getElementById('welcomeSubtitle').innerText = `ID: ${currentUser.school_id} • Pre-order ahead for your next break at OMSU - Mamburao.`;

        if (currentUser.role === 'staff') {
            switchToStaffBtn.classList.remove('hidden');
            showView('staffView');
            renderStaffDashboard();
            return;
        } else {
            switchToStaffBtn.classList.add('hidden');
        }
    } else {
        openAuthBtn.classList.remove('hidden');
        userBadgeGroup.classList.add('hidden');
        userBadgeGroup.classList.remove('flex');
        switchToStaffBtn.classList.add('hidden');
        document.getElementById('welcomeTitle').innerText = "Skip the Break-Time Queue at OMSU - Mamburao";
        document.getElementById('welcomeSubtitle').innerText = "Browse today's menu and AI recommendations, or create an account / log in with your School ID or Email to order.";
    }

    showView('dashboardView');
    renderDashboard();
}

function showView(viewId) {
    ['dashboardView', 'staffView'].forEach(id => {
        document.getElementById(id).classList.toggle('hidden', id !== viewId);
    });
}

function openAuthModal(tab = 'login') {
    switchAuthTab(tab);
    document.getElementById('authModal').classList.remove('hidden');
}

function closeAuthModal() {
    document.getElementById('authModal').classList.add('hidden');
    document.getElementById('authAlert').classList.add('hidden');
}

function switchAuthTab(tab) {
    const isLogin = tab === 'login';
    document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
    document.getElementById('signupForm').classList.toggle('hidden', isLogin);
    document.getElementById('authAlert').classList.add('hidden');
    document.getElementById('tabLogin').className = isLogin ? 'py-3 text-blue-900 border-b-2 border-blue-900 bg-blue-50' : 'py-3 text-slate-500';
    document.getElementById('tabSignup').className = !isLogin ? 'py-3 text-blue-900 border-b-2 border-blue-900 bg-blue-50' : 'py-3 text-slate-500';
}

async function handleLogin(e) {
    e.preventDefault();
    const idInput = document.getElementById('loginIdentifier').value.trim();
    const passInput = document.getElementById('loginPassword').value;
    const users = await dbGetUsers();
    const found = users.find(u => (u.email.toLowerCase() === idInput.toLowerCase() || u.school_id.toLowerCase() === idInput.toLowerCase()) && u.password === passInput);

    if (!found) {
        const alertBox = document.getElementById('authAlert');
        alertBox.innerText = "Invalid Email/School ID or Password.";
        alertBox.classList.remove('hidden');
        return;
    }
    currentUser = found;
    localStorage.setItem("sb_session", JSON.stringify(found));
    closeAuthModal();
    initApp();
}

async function handleSignup(e) {
    e.preventDefault();
    try {
        const newUser = await dbCreateUser({
            full_name: document.getElementById('regName').value.trim(),
            school_id: document.getElementById('regSchoolId').value.trim(),
            role: document.getElementById('regRole').value,
            email: document.getElementById('regEmail').value.trim(),
            password: document.getElementById('regPassword').value
        });
        currentUser = newUser;
        localStorage.setItem("sb_session", JSON.stringify(newUser));
        closeAuthModal();
        initApp();
    } catch (err) {
        const alertBox = document.getElementById('authAlert');
        alertBox.innerText = err.message;
        alertBox.classList.remove('hidden');
    }
}

function logout() {
    currentUser = null;
    localStorage.removeItem("sb_session");
    cart = [];
    initApp();
}

// ==================== WELCOME DASHBOARD & ORDERING LOGIC ====================
function setMenuCategory(category) {
    selectedCategory = category;
    document.querySelectorAll('.cat-btn').forEach(btn => {
        const isActive = btn.dataset.category === category;
        btn.className = isActive
            ? 'cat-btn px-3.5 py-1.5 rounded-full text-xs font-bold bg-blue-900 text-white'
            : 'cat-btn px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white text-slate-700 border border-slate-300 hover:bg-blue-50';
    });
    renderMenuGrid();
}

function setMenuSearch(query) {
    menuSearchQuery = query.trim().toLowerCase();
    renderMenuGrid();
}

function renderMenuGrid() {
    const filtered = menuCache.filter(item => {
        const matchesCategory = selectedCategory === "All" || item.category === selectedCategory;
        const matchesQuery = !menuSearchQuery ||
            item.name.toLowerCase().includes(menuSearchQuery) ||
            item.dietary_tags.toLowerCase().includes(menuSearchQuery) ||
            item.category.toLowerCase().includes(menuSearchQuery);
        return matchesCategory && matchesQuery;
    });

    const grid = document.getElementById('menuGrid');
    if (filtered.length === 0) {
        grid.innerHTML = '<p class="text-sm text-slate-500 col-span-full bg-white p-6 rounded-xl border text-center">No dishes match your current filter or search.</p>';
        return;
    }

    grid.innerHTML = filtered.map(item => `
        <div class="bg-white p-4 rounded-xl shadow border flex flex-col justify-between">
            <div>
                <div class="flex justify-between items-start">
                    <h3 class="font-bold text-base">${item.name}</h3>
                    <span class="font-bold text-blue-900">₱${Number(item.price).toFixed(2)}</span>
                </div>
                <p class="text-xs text-slate-500 mt-1">${item.category} • ${item.calories} kcal</p>
                <p class="text-xs mt-1 ${item.stock > 5 ? 'text-blue-800' : 'text-red-600 font-semibold'}">
                    ${item.stock > 0 ? `Available: ${item.stock} left` : 'Out of Stock'}
                </p>
            </div>
            <button onclick="addToCart(${item.id})" ${item.stock <= 0 ? 'disabled' : ''}
                class="mt-3 w-full py-1.5 rounded-lg text-sm font-medium ${item.stock > 0 ? 'bg-blue-100 text-blue-900 hover:bg-blue-200' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}">
                + Add to Order
            </button>
        </div>
    `).join('');
}

async function renderDashboard() {
    menuCache = await dbGetMenu();
    const orders = await dbGetOrders();

    const availableDishes = menuCache.filter(m => m.stock > 0).length;
    const activeOrdersCount = orders.filter(o => o.status !== 'Completed').length;

    document.getElementById('dashAvailableCount').innerText = availableDishes;
    document.getElementById('dashQueueCount').innerText = activeOrdersCount;

    renderMenuGrid();
    renderUserOrders();
}

function addToCart(id) {
    const item = menuCache.find(m => m.id == id);
    const existing = cart.find(c => c.id == id);
    if (existing) {
        if (existing.qty < item.stock) existing.qty++;
        else alert("Maximum available stock reached!");
    } else {
        cart.push({ id: item.id, name: item.name, price: Number(item.price), qty: 1 });
    }
    renderCart();
}

function renderCart() {
    const container = document.getElementById('cartItems');
    if (cart.length === 0) {
        container.innerHTML = 'Your cart is empty.';
        document.getElementById('cartTotal').innerText = '0.00';
        return;
    }
    let total = 0;
    container.innerHTML = cart.map((c, idx) => {
        total += c.price * c.qty;
        return `<div class="flex justify-between items-center border-b pb-1">
            <span>${c.name} (x${c.qty})</span>
            <div>
                <span class="mr-3 font-medium">₱${(c.price * c.qty).toFixed(2)}</span>
                <button onclick="cart.splice(${idx},1); renderCart();" class="text-red-500 text-xs">Remove</button>
            </div>
        </div>`;
    }).join('');
    document.getElementById('cartTotal').innerText = total.toFixed(2);
}

function askAI() {
    const budget = Number(document.getElementById('aiBudget').value || 100);
    const diet = document.getElementById('aiDiet').value;
    let matches = menuCache.filter(m => m.stock > 0 && Number(m.price) <= budget);
    if (diet !== 'any') {
        matches = matches.filter(m => m.dietary_tags.includes(diet));
    }
    matches.sort((a, b) => b.price - a.price);

    const box = document.getElementById('aiResult');
    box.classList.remove('hidden');
    if (matches.length > 0) {
        box.innerHTML = `<p class="font-medium text-blue-950 mb-2">Best available picks within ₱${budget}:</p>` +
            matches.slice(0, 3).map(r => `
                <div class="flex justify-between items-center bg-white p-2 rounded border mb-1">
                    <span><strong>${r.name}</strong> - ₱${r.price} (${r.calories} kcal)</span>
                    <button onclick="addToCart(${r.id})" class="bg-blue-900 text-white px-2 py-1 rounded text-xs">+ Add</button>
                </div>
            `).join('');
    } else {
        box.innerHTML = `<p class="text-amber-800">No exact match found under ₱${budget} for "${diet}". Try increasing your budget slightly!</p>`;
    }
}

async function submitOrder() {
    if (!currentUser) {
        alert("Please create an account or log in with your School ID / Email to place your pre-order.");
        openAuthModal('signup');
        return;
    }
    if (cart.length === 0) return alert("Please add at least one item.");

    const pickup_time = document.getElementById('pickupTime').value;
    const total = cart.reduce((sum, i) => sum + i.price * i.qty, 0);

    for (const item of cart) {
        const menuItem = menuCache.find(m => m.id == item.id);
        await dbUpdateStock(item.id, menuItem.stock - item.qty);
    }

    const order = await dbCreateOrder({
        student_name: currentUser.full_name,
        student_id: currentUser.school_id,
        pickup_time,
        items_json: JSON.stringify(cart),
        total_amount: total,
        status: "Pending"
    });

    alert(`Order #${order.id} placed! Pick up at ${pickup_time}.`);
    cart = [];
    renderCart();
    renderDashboard();
}

async function renderUserOrders() {
    const list = document.getElementById('myOrdersList');
    if (!currentUser) {
        list.innerHTML = '<p class="text-slate-400">Sign up or log in with your ID or Email to track your orders.</p>';
        return;
    }
    const allOrders = await dbGetOrders();
    const myOrders = allOrders.filter(o => o.student_id === currentUser.school_id);
    if (myOrders.length === 0) {
        list.innerHTML = '<p class="text-slate-400">No pre-orders yet.</p>';
        return;
    }
    list.innerHTML = myOrders.map(o => {
        const items = JSON.parse(o.items_json).map(i => `${i.qty}x ${i.name}`).join(', ');
        const badgeColor = o.status === 'Ready for Pickup' ? 'bg-blue-100 text-blue-900' :
                           o.status === 'Preparing' ? 'bg-indigo-100 text-indigo-900' : 'bg-amber-100 text-amber-900';
        return `
        <div class="border rounded-lg p-3 bg-slate-50">
            <div class="flex justify-between font-semibold">
                <span>Order #${o.id} (${o.pickup_time})</span>
                <span class="px-2 py-0.5 rounded text-xs ${badgeColor}">${o.status}</span>
            </div>
            <p class="text-xs text-slate-600 mt-1">${items} — <strong>₱${Number(o.total_amount).toFixed(2)}</strong></p>
        </div>`;
    }).join('');
}

// ==================== STAFF LOGIC ====================
async function renderStaffDashboard() {
    const orders = await dbGetOrders();
    const menu = await dbGetMenu();

    document.getElementById('statOrders').innerText = orders.length;
    const revenue = orders.reduce((sum, o) => sum + Number(o.total_amount), 0);
    document.getElementById('statRevenue').innerText = `₱${revenue.toFixed(2)}`;

    const activeOrders = orders.filter(o => o.status !== 'Completed');
    document.getElementById('orderQueue').innerHTML = activeOrders.length === 0
        ? '<p class="text-sm text-slate-500">No active pre-orders in queue.</p>'
        : activeOrders.map(o => {
            const items = JSON.parse(o.items_json).map(i => `${i.qty}x ${i.name}`).join(', ');
            return `
            <div class="border rounded-lg p-3 bg-slate-50 flex flex-col gap-2">
                <div class="flex justify-between items-center">
                    <span class="font-bold text-slate-800">Order #${o.id} — ${o.student_name} (${o.student_id})</span>
                    <span class="text-xs font-semibold px-2 py-0.5 rounded bg-amber-200 text-amber-950">${o.pickup_time}</span>
                </div>
                <p class="text-sm text-slate-700">${items}</p>
                <div class="flex justify-between items-center mt-1">
                    <span class="font-bold text-blue-900">₱${Number(o.total_amount).toFixed(2)} • ${o.status}</span>
                    <div class="space-x-1">
                        <button onclick="changeStatus(${o.id}, 'Preparing')" class="bg-indigo-600 text-white px-2 py-1 rounded text-xs">Preparing</button>
                        <button onclick="changeStatus(${o.id}, 'Ready for Pickup')" class="bg-blue-800 text-white px-2 py-1 rounded text-xs">Ready</button>
                        <button onclick="changeStatus(${o.id}, 'Completed')" class="bg-slate-600 text-white px-2 py-1 rounded text-xs">Done</button>
                    </div>
                </div>
            </div>`;
        }).join('');

    document.getElementById('inventoryTable').innerHTML = menu.map(i => {
        const badge = i.stock <= 5
            ? '<span class="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded">Low Stock</span>'
            : '<span class="text-xs bg-blue-100 text-blue-900 px-2 py-0.5 rounded">Optimal</span>';
        return `
        <tr class="border-b">
            <td class="p-2 font-medium">${i.name}</td>
            <td class="p-2 font-bold">${i.stock}</td>
            <td class="p-2">${badge}</td>
            <td class="p-2"><button onclick="restockItem(${i.id}, ${Number(i.stock) + 10})" class="bg-blue-900 text-white px-2 py-1 rounded text-xs">+10</button></td>
        </tr>`;
    }).join('');
}

async function changeStatus(id, status) {
    await dbUpdateOrderStatus(id, status);
    renderStaffDashboard();
}

async function restockItem(id, newStock) {
    await dbUpdateStock(id, newStock);
    renderStaffDashboard();
}

async function addDish(e) {
    e.preventDefault();
    await dbAddMenuItem({
        name: document.getElementById('dishName').value,
        price: Number(document.getElementById('dishPrice').value),
        stock: Number(document.getElementById('dishStock').value),
        calories: Number(document.getElementById('dishCal').value),
        category: document.getElementById('dishCat').value,
        dietary_tags: document.getElementById('dishTags').value
    });
    e.target.reset();
    renderStaffDashboard();
    alert("New dish added!");
}

initApp();