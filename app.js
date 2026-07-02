// ============================================
// MINAH BANK - Complete Application Logic
// Single file SPA with all features
// ============================================

import { auth, db, googleProvider } from './firebase.js';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  reauthenticateWithCredential,
  EmailAuthProvider,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc, setDoc, getDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit,
  getDocs, addDoc, increment, serverTimestamp,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ============================================
// GLOBAL STATE
// ============================================
let currentUser = null;
let currentUserData = null;
let recipientData = null;
let allTransactions = [];
let validateTimeout = null;
let isEditing = false;

// ============================================
// UTILITY FUNCTIONS
// ============================================
const generateAccountNumber = () => Math.floor(1000000000 + Math.random() * 9000000000).toString();
const generatePIN = () => Math.floor(1000 + Math.random() * 9000).toString();
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const isValidAccountNumber = (acc) => /^\d{10}$/.test(acc);

const formatCurrency = (amount) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2
}).format(amount);

const formatDate = (timestamp) => {
  const date = timestamp?.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
};

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
};

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  const icons = {
    success: 'fa-check',
    error: 'fa-xmark',
    info: 'fa-info'
  };
  toast.innerHTML = `
    <span class="toast-icon"><i class="fa-solid ${icons[type] || icons.info}"></i></span>
    <span>${message}</span>
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.style.display = 'flex';
  setTimeout(() => modal.classList.add('show'), 10);
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('show');
  setTimeout(() => {
    modal.style.display = 'none';
  }, 300);
}

function showPINModal(userPIN) {
  return new Promise((resolve, reject) => {
    const modal = document.createElement('div');
    modal.className = 'pin-modal';
    modal.innerHTML = `
      <div class="pin-modal-content">
        <h3>Enter Your PIN</h3>
        <p class="pin-subtitle">Please enter your 4-digit PIN to continue</p>
        <div class="pin-input-group">
          <input type="password" class="pin-input" maxlength="4" inputmode="numeric" autofocus>
        </div>
        <div class="pin-actions">
          <button class="btn btn-secondary" id="pin-cancel">Cancel</button>
          <button class="btn btn-primary" id="pin-confirm">Confirm</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    setTimeout(() => modal.classList.add('show'), 10);

    const input = modal.querySelector('.pin-input');
    const cancelBtn = modal.querySelector('#pin-cancel');
    const confirmBtn = modal.querySelector('#pin-confirm');

    input.focus();
    input.addEventListener('input', () => {
      if (input.value.length === 4) confirmBtn.click();
    });

    const close = () => {
      modal.classList.remove('show');
      setTimeout(() => modal.remove(), 300);
    };

    cancelBtn.addEventListener('click', () => { close(); reject(new Error('Cancelled')); });
    confirmBtn.addEventListener('click', () => {
      if (input.value.length !== 4) return showToast('Enter 4-digit PIN', 'error');
      if (input.value !== userPIN) {
        showToast('Incorrect PIN', 'error');
        input.value = '';
        input.focus();
        return;
      }
      close();
      resolve(input.value);
    });
    modal.addEventListener('click', (e) => { if (e.target === modal) cancelBtn.click(); });
  });
}

async function verifyPIN() {
  if (!currentUser || !currentUserData) {
    showToast('Please log in again', 'error');
    throw new Error('Not authenticated');
  }

  if (!currentUserData.pin) {
    showToast('Create a PIN before making this transaction', 'error');
    throw new Error('PIN missing');
  }

  await showPINModal(currentUserData.pin);
  return true;
}

function imageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function generateQRCode(data, size = 200) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = size; canvas.height = size;
  const modules = 25, moduleSize = size / modules;
  const hash = simpleHash(data);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  drawFinderPattern(ctx, 0, 0, moduleSize);
  drawFinderPattern(ctx, (modules - 7) * moduleSize, 0, moduleSize);
  drawFinderPattern(ctx, 0, (modules - 7) * moduleSize, moduleSize);
  for (let i = 0; i < modules; i++) {
    for (let j = 0; j < modules; j++) {
      if (isInFinderPattern(i, j, modules)) continue;
      const index = (i * modules + j) % hash.length;
      if (hash.charCodeAt(index) % 2 === 0) {
        ctx.fillRect(j * moduleSize, i * moduleSize, moduleSize, moduleSize);
      }
    }
  }
  return canvas.toDataURL();
}

function simpleHash(str) {
  let hash = '';
  for (let i = 0; i < str.length; i++) hash += str.charCodeAt(i).toString(2).padStart(8, '0');
  return hash.padEnd(625, hash);
}

function drawFinderPattern(ctx, x, y, ms) {
  ctx.fillStyle = '#000000'; ctx.fillRect(x, y, ms * 7, ms * 7);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x + ms, y + ms, ms * 5, ms * 5);
  ctx.fillStyle = '#000000'; ctx.fillRect(x + ms * 2, y + ms * 2, ms * 3, ms * 3);
}

function isInFinderPattern(i, j, m) {
  if (i < 8 && j < 8) return true;
  if (i < 8 && j >= m - 8) return true;
  if (i >= m - 8 && j < 8) return true;
  return false;
}

function generateDefaultAvatar(letter) {
  const canvas = document.createElement('canvas');
  canvas.width = 150; canvas.height = 150;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 150, 150);
  gradient.addColorStop(0, '#667eea'); gradient.addColorStop(1, '#764ba2');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 150, 150);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 60px Arial';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(letter.toUpperCase(), 75, 75);
  return canvas.toDataURL();
}

function getTransactionIcon(type) {
  const icons = {
    deposit: 'fa-sack-dollar',
    withdraw: 'fa-money-bill-transfer',
    send: 'fa-paper-plane',
    receive: 'fa-inbox'
  };
  return `<i class="fa-solid ${icons[type] || 'fa-credit-card'}"></i>`;
}

// ============================================
// PAGE NAVIGATION (SPA)
// ============================================
window.showAuth = function(mode) {
  document.getElementById('page-landing').style.display = 'none';
  document.getElementById('page-auth').style.display = 'flex';
  document.getElementById('login-form').style.display = mode === 'login' ? 'block' : 'none';
  document.getElementById('signup-form').style.display = mode === 'signup' ? 'block' : 'none';
};

window.navigateTo = function(pageName) {
  document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
  const target = document.getElementById(`page-${pageName}`);
  if (target) target.classList.add('active');
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
  const navLink = document.querySelector(`.nav-link[data-page="${pageName}"]`);
  if (navLink) navLink.classList.add('active');
  const titles = {
    dashboard: 'Dashboard', send: 'Send Money', deposit: 'Deposit',
    withdraw: 'Withdraw', transactions: 'Transaction History',
    profile: 'Profile', settings: 'Settings'
  };
  document.getElementById('page-title').textContent = titles[pageName] || 'Dashboard';
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('show');
  requestAnimationFrame(() => loadPageData(pageName));
};

async function loadPageData(page) {
  if (!currentUser) return;
  if (page === 'dashboard') await loadDashboard();
  if (page === 'transactions') await loadAllTransactions();
  if (page === 'profile') await loadProfile();
  if (page === 'send' || page === 'withdraw') {
    document.getElementById(page === 'send' ? 'available-balance' : 'withdraw-balance').textContent =
      formatCurrency(currentUserData?.balance || 0);
  }
}

// ============================================
// AUTHENTICATION
// ============================================
function initAuth() {
  document.getElementById('login-btn').addEventListener('click', handleLogin);
  document.getElementById('signup-btn').addEventListener('click', handleSignup);
  document.getElementById('google-login-btn').addEventListener('click', handleGoogleSignIn);
  document.getElementById('google-signup-btn').addEventListener('click', handleGoogleSignIn);
  document.getElementById('forgot-password-link').addEventListener('click', (e) => {
    e.preventDefault();
    openModal('password-reset-modal');
  });
  document.getElementById('cancel-password-reset').addEventListener('click', () => closeModal('password-reset-modal'));
  document.getElementById('submit-password-reset').addEventListener('click', handlePasswordReset);
  document.getElementById('forgot-pin-btn').addEventListener('click', () => openModal('forgot-pin-modal'));
  document.getElementById('cancel-forgot-pin').addEventListener('click', () => closeModal('forgot-pin-modal'));
  document.getElementById('submit-forgot-pin').addEventListener('click', handleForgotPIN);

  onAuthStateChanged(auth, async (user) => {
    if (user) {
      currentUser = user;
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      if (userDoc.exists()) {
        currentUserData = userDoc.data();
        showApp();
      }
    } else {
      currentUser = null;
      currentUserData = null;
      document.getElementById('app-shell').style.display = 'none';
      document.getElementById('page-landing').style.display = 'block';
      document.getElementById('page-auth').style.display = 'none';
    }
  });
}

async function handleLogin() {
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  if (!email || !password) return showToast('Fill in all fields', 'error');
  if (!isValidEmail(email)) return showToast('Invalid email', 'error');

  const btn = document.getElementById('login-btn');
  try {
    btn.disabled = true; btn.textContent = 'Logging in...';
    await signInWithEmailAndPassword(auth, email, password);
    showToast('Login successful!', 'success');
    showApp();
    navigateTo('dashboard');
  } catch (error) {
    const messages = {
      'auth/user-not-found': 'No account found',
      'auth/wrong-password': 'Incorrect password',
      'auth/invalid-credential': 'Invalid credentials'
    };
    showToast(messages[error.code] || 'Login failed', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Login';
  }
}

async function handleSignup() {
  const name = document.getElementById('signup-name').value.trim();
  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const pin = document.getElementById('signup-pin').value.trim();
  const confirmPin = document.getElementById('signup-confirm-pin').value.trim();
  if (!name || !email || !password || !pin || !confirmPin) return showToast('Fill in all fields', 'error');
  if (!isValidEmail(email)) return showToast('Invalid email', 'error');
  if (password.length < 6) return showToast('Password min 6 characters', 'error');
  if (!/^\d{4}$/.test(pin)) return showToast('PIN must be 4 digits', 'error');
  if (pin !== confirmPin) return showToast('PINs do not match', 'error');

  const btn = document.getElementById('signup-btn');
  try {
    btn.disabled = true; btn.textContent = 'Creating...';
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });

    const accountNumber = generateAccountNumber();

    await setDoc(doc(db, 'users', cred.user.uid), {
      displayName: name, email, accountNumber, pin,
      balance: 0, photoURL: '', createdAt: new Date(),
      settings: { darkMode: false, notifications: true }
    });

    document.getElementById('new-account-number').textContent = accountNumber;
    document.getElementById('created-pin').textContent = pin;
    const modal = document.getElementById('account-created-modal');
    modal.style.display = 'flex';
    setTimeout(() => modal.classList.add('show'), 10);
  } catch (error) {
    const messages = {
      'auth/email-already-in-use': 'Email already registered',
      'auth/weak-password': 'Password too weak'
    };
    showToast(messages[error.code] || 'Signup failed', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Create Account';
  }
}

async function handlePasswordReset() {
  const emailInput = document.getElementById('password-reset-email');
  const email = emailInput.value.trim();
  if (!email) return showToast('Enter your email address', 'error');
  const btn = document.getElementById('submit-password-reset');
  try {
    btn.disabled = true; btn.textContent = 'Sending...';
    await sendPasswordResetEmail(auth, email);
    showToast('Password reset link sent!', 'success');
    emailInput.value = '';
    closeModal('password-reset-modal');
  } catch (error) {
    const messages = {
      'auth/user-not-found': 'No account found for that email',
      'auth/invalid-email': 'Invalid email address'
    };
    showToast(messages[error.code] || 'Could not send reset link', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Send Reset Link';
  }
}

async function handleForgotPIN() {
  if (!currentUser) return showToast('Please log in first', 'error');
  const hasPasswordProvider = currentUser.providerData.some(pd => pd.providerId === 'password');
  if (!hasPasswordProvider) return showToast('This account does not support password login', 'error');
  const password = document.getElementById('forgot-pin-current-password').value;
  const newPin = document.getElementById('forgot-pin-new').value.trim();
  const confirmPin = document.getElementById('forgot-pin-confirm').value.trim();
  if (!password || !newPin || !confirmPin) return showToast('Fill in all fields', 'error');
  if (!/^[0-9]{4}$/.test(newPin)) return showToast('PIN must be 4 digits', 'error');
  if (newPin !== confirmPin) return showToast('PINs do not match', 'error');
  const btn = document.getElementById('submit-forgot-pin');
  try {
    btn.disabled = true; btn.textContent = 'Resetting...';
    const credential = EmailAuthProvider.credential(currentUser.email, password);
    await reauthenticateWithCredential(currentUser, credential);
    await updateDoc(doc(db, 'users', currentUser.uid), { pin: newPin });
    currentUserData.pin = newPin;
    showToast('PIN reset successful!', 'success');
    document.getElementById('forgot-pin-current-password').value = '';
    document.getElementById('forgot-pin-new').value = '';
    document.getElementById('forgot-pin-confirm').value = '';
    closeModal('forgot-pin-modal');
  } catch (error) {
    const messages = {
      'auth/wrong-password': 'Password incorrect',
      'auth/invalid-credential': 'Invalid credential'
    };
    showToast(messages[error.code] || 'Unable to reset PIN', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Reset PIN';
  }
}

async function refreshTransactions() {
  await loadRecentTransactions();
  if (document.getElementById('page-transactions').classList.contains('active')) {
    await loadAllTransactions();
  }
}

async function handleGoogleSignIn() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    const userDoc = await getDoc(doc(db, 'users', user.uid));

    if (!userDoc.exists()) {
      const accountNumber = generateAccountNumber();
      const pin = generatePIN();
      await setDoc(doc(db, 'users', user.uid), {
        displayName: user.displayName || 'User',
        email: user.email, accountNumber, pin,
        balance: 0, photoURL: user.photoURL || '',
        createdAt: new Date(),
        settings: { darkMode: false, notifications: true }
      });
      document.getElementById('new-account-number').textContent = accountNumber;
      document.getElementById('created-pin').textContent = pin;
      const modal = document.getElementById('account-created-modal');
      modal.style.display = 'flex';
      setTimeout(() => modal.classList.add('show'), 10);
    } else {
      showToast('Welcome back!', 'success');
    }
  } catch (error) {
    console.error(error);
    showToast('Google sign-in failed', 'error');
  }
}

function showApp() {
  document.getElementById('page-landing').style.display = 'none';
  document.getElementById('page-auth').style.display = 'none';
  document.getElementById('app-shell').style.display = 'block';
  navigateTo('dashboard');
}

// ============================================
// DASHBOARD
// ============================================
async function loadDashboard() {
  if (!currentUserData) return;
  document.getElementById('greeting').textContent = getGreeting();
  document.getElementById('user-name').textContent = `Welcome back, ${currentUserData.displayName || 'User'}!`;
  document.getElementById('balance-amount').textContent = formatCurrency(currentUserData.balance || 0);
  document.getElementById('account-number').textContent = currentUserData.accountNumber || '';
  const qrCode = document.getElementById('qr-code');
  if (qrCode) {
    requestAnimationFrame(() => {
      qrCode.src = generateQRCode(currentUserData.accountNumber || '', 120);
    });
  }
  await loadRecentTransactions();
}

async function loadRecentTransactions() {
  try {
    const q = query(
      collection(db, 'users', currentUser.uid, 'transactions'),
      orderBy('timestamp', 'desc'), limit(10)
    );
    const snapshot = await getDocs(q);
    const list = document.getElementById('transactions-list');
    if (snapshot.empty) {
      list.innerHTML = '<p class="empty-state">No transactions yet</p>';
      return;
    }
    list.innerHTML = '';
    snapshot.forEach(doc => list.appendChild(createTransactionElement(doc.data())));
  } catch (error) {
    console.error(error);
  }
}

function createTransactionElement(transaction) {
  const div = document.createElement('div');
  div.className = 'transaction-item';
  const isIncome = transaction.type === 'deposit' || transaction.type === 'receive';
  div.innerHTML = `
    <div class="transaction-icon">${getTransactionIcon(transaction.type)}</div>
    <div class="transaction-details">
      <p class="transaction-title">${transaction.description || transaction.type}</p>
      <p class="transaction-date">${formatDate(transaction.timestamp)}</p>
    </div>
    <div class="transaction-amount ${isIncome ? 'income' : 'expense'}">
      ${isIncome ? '+' : '-'}${formatCurrency(transaction.amount)}
    </div>
  `;
  return div;
}

// ============================================
// SEND MONEY
// ============================================
function initSendMoney() {
  const input = document.getElementById('recipient-account');
  const status = document.getElementById('recipient-status');

  input.addEventListener('input', async (e) => {
    const acc = e.target.value.trim();
    if (validateTimeout) clearTimeout(validateTimeout);
    if (!acc) { status.textContent = ''; status.className = 'field-status'; recipientData = null; return; }
    if (acc.length < 10) {
      status.textContent = 'Enter 10-digit account number';
      status.className = 'field-status info';
      recipientData = null;
      return;
    }
    if (!isValidAccountNumber(acc)) {
      status.textContent = 'Invalid format';
      status.className = 'field-status error';
      recipientData = null;
      return;
    }
    validateTimeout = setTimeout(() => validateRecipient(acc), 500);
  });

  document.getElementById('send-btn').addEventListener('click', handleSend);
}

async function validateRecipient(accountNumber) {
  const status = document.getElementById('recipient-status');
  try {
    status.textContent = 'Validating...';
    status.className = 'field-status info';
    const q = query(collection(db, 'users'), where('accountNumber', '==', accountNumber));
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      status.textContent = 'Account not found';
      status.className = 'field-status error';
      recipientData = null;
      return;
    }
    const recipientDoc = snapshot.docs[0];
    if (recipientDoc.id === currentUser.uid) {
      status.textContent = 'Cannot send to yourself';
      status.className = 'field-status error';
      recipientData = null;
      return;
    }
    recipientData = { uid: recipientDoc.id, ...recipientDoc.data() };
    status.innerHTML = `<i class="fa-solid fa-check"></i> ${recipientData.displayName}`;
    status.className = 'field-status success';
  } catch (error) {
    status.textContent = 'Validation failed';
    status.className = 'field-status error';
    recipientData = null;
  }
}

async function handleSend() {
  const accountNumber = document.getElementById('recipient-account').value.trim();
  const amount = parseFloat(document.getElementById('send-amount').value);
  const description = document.getElementById('send-description').value.trim() || 'Money transfer';
  const btn = document.getElementById('send-btn');

  if (!isValidAccountNumber(accountNumber) || !recipientData) return showToast('Valid recipient required', 'error');
  if (!amount || amount <= 0) return showToast('Enter valid amount', 'error');
  if (amount > (currentUserData.balance || 0)) return showToast('Insufficient funds', 'error');

  try {
    await verifyPIN();
    btn.disabled = true; btn.textContent = 'Processing...';
    await runTransaction(db, async (tx) => {
      const senderRef = doc(db, 'users', currentUser.uid);
      const recipientRef = doc(db, 'users', recipientData.uid);
      const senderDoc = await tx.get(senderRef);
      const recipientDoc = await tx.get(recipientRef);
      if (!senderDoc.exists() || !recipientDoc.exists()) throw new Error('User not found');
      if ((senderDoc.data().balance || 0) < amount) throw new Error('Insufficient funds');
      tx.update(senderRef, { balance: increment(-amount) });
      tx.update(recipientRef, { balance: increment(amount) });
      const ts = serverTimestamp();
      tx.set(doc(collection(db, 'users', currentUser.uid, 'transactions')), {
        type: 'send', amount, description,
        recipientName: recipientData.displayName,
        recipientAccount: recipientData.accountNumber,
        timestamp: ts, status: 'completed'
      });
      tx.set(doc(collection(db, 'users', recipientData.uid, 'transactions')), {
        type: 'receive', amount, description,
        senderName: currentUserData.displayName,
        senderAccount: currentUserData.accountNumber,
        timestamp: ts, status: 'completed'
      });
    });
    showToast('Money sent!', 'success');
    setTimeout(() => navigateTo('dashboard'), 1500);
  } catch (error) {
    if (error.message !== 'Cancelled') showToast('Transfer failed', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Send Money';
  }
}

// ============================================
// DEPOSIT
// ============================================
function initDeposit() {
  document.getElementById('deposit-btn').addEventListener('click', async () => {
    const amount = parseFloat(document.getElementById('deposit-amount').value);
    const description = document.getElementById('deposit-description').value.trim() || 'Deposit';
    const btn = document.getElementById('deposit-btn');
    if (!amount || amount <= 0) return showToast('Enter valid amount', 'error');
    if (!currentUser || !currentUserData) return showToast('Please login again', 'error');
    if (!currentUserData.pin) return showToast('Create a PIN before depositing', 'error');

    try {
      btn.disabled = true;
      btn.textContent = 'Verify PIN...';
      await verifyPIN();
      btn.textContent = 'Processing...';

      currentUserData.balance = (currentUserData.balance || 0) + amount;
      document.getElementById('deposit-amount').value = '';
      document.getElementById('deposit-description').value = '';
      document.getElementById('balance-amount').textContent = formatCurrency(currentUserData.balance);
      await updateDoc(doc(db, 'users', currentUser.uid), { balance: increment(amount) });
      await addDoc(collection(db, 'users', currentUser.uid, 'transactions'), {
        type: 'deposit', amount, description,
        timestamp: serverTimestamp(), status: 'completed'
      });
      await refreshTransactions();
      showToast('Deposit successful!', 'success');
      navigateTo('dashboard');
    } catch (error) {
      if (error.message !== 'Cancelled') showToast('Deposit failed', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Deposit';
    }
  });
}

// ============================================
// WITHDRAW
// ============================================
function initWithdraw() {
  document.getElementById('withdraw-btn').addEventListener('click', async () => {
    const amount = parseFloat(document.getElementById('withdraw-amount').value);
    const description = document.getElementById('withdraw-description').value.trim() || 'Withdrawal';
    const btn = document.getElementById('withdraw-btn');
    if (!amount || amount <= 0) return showToast('Enter valid amount', 'error');
    if (amount > (currentUserData.balance || 0)) return showToast('Insufficient funds', 'error');
    try {
      await verifyPIN();
      btn.disabled = true; btn.textContent = 'Processing...';
      await updateDoc(doc(db, 'users', currentUser.uid), { balance: increment(-amount) });
      await addDoc(collection(db, 'users', currentUser.uid, 'transactions'), {
        type: 'withdraw', amount, description,
        timestamp: serverTimestamp(), status: 'completed'
      });
      currentUserData.balance = (currentUserData.balance || 0) - amount;
      document.getElementById('balance-amount').textContent = formatCurrency(currentUserData.balance);
      await refreshTransactions();
      showToast('Withdrawal successful!', 'success');
      setTimeout(() => navigateTo('dashboard'), 1500);
    } catch (error) {
      if (error.message !== 'Cancelled') showToast('Withdrawal failed', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Withdraw';
    }
  });
}

// ============================================
// TRANSACTIONS HISTORY
// ============================================
async function loadAllTransactions() {
  try {
    const q = query(
      collection(db, 'users', currentUser.uid, 'transactions'),
      orderBy('timestamp', 'desc')
    );
    const snapshot = await getDocs(q);
    allTransactions = [];
    let totalIncome = 0, totalExpenses = 0;
    snapshot.forEach(doc => {
      const t = doc.data();
      allTransactions.push({ id: doc.id, ...t });
      if (t.type === 'deposit' || t.type === 'receive') totalIncome += t.amount;
      else totalExpenses += t.amount;
    });
    document.getElementById('total-income').textContent = formatCurrency(totalIncome);
    document.getElementById('total-expenses').textContent = formatCurrency(totalExpenses);
    renderTransactions(allTransactions);
  } catch (error) {
    console.error(error);
  }
}

function renderTransactions(transactions) {
  const list = document.getElementById('all-transactions-list');
  if (transactions.length === 0) {
    list.innerHTML = '<p class="empty-state">No transactions found</p>';
    return;
  }
  list.innerHTML = '';
  transactions.forEach(t => list.appendChild(createTransactionElement(t)));
}

function initTransactions() {
  const search = document.getElementById('search-input');
  const filter = document.getElementById('filter-select');
  const applyFilters = () => {
    const term = search.value.toLowerCase();
    const type = filter.value;
    let filtered = allTransactions;
    if (type === 'income') filtered = filtered.filter(t => t.type === 'deposit' || t.type === 'receive');
    else if (type === 'expenses') filtered = filtered.filter(t => t.type === 'withdraw' || t.type === 'send');
    if (term) filtered = filtered.filter(t =>
      (t.description || '').toLowerCase().includes(term) || t.type.toLowerCase().includes(term)
    );
    renderTransactions(filtered);
  };
  search.addEventListener('input', applyFilters);
  filter.addEventListener('change', applyFilters);
}

// ============================================
// PROFILE
// ============================================
async function loadProfile() {
  if (!currentUserData) return;
  document.getElementById('display-name').textContent = currentUserData.displayName || 'User';
  document.getElementById('display-email').textContent = currentUserData.email || '';
  document.getElementById('display-account').textContent = currentUserData.accountNumber || '';
  const createdAt = currentUserData.createdAt?.toDate ? currentUserData.createdAt.toDate() : new Date();
  document.getElementById('display-joined').textContent = createdAt.toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric'
  });
  const pic = document.getElementById('profile-picture');
  pic.src = currentUserData.photoURL || generateDefaultAvatar(currentUserData.displayName || 'U');
  document.getElementById('edit-name').value = currentUserData.displayName || '';
  document.getElementById('edit-email').value = currentUserData.email || '';
}

function initProfile() {
  document.getElementById('edit-toggle').addEventListener('click', () => {
    isEditing = !isEditing;
    document.getElementById('display-name').style.display = isEditing ? 'none' : 'block';
    document.getElementById('display-email').style.display = isEditing ? 'none' : 'block';
    document.getElementById('edit-name').style.display = isEditing ? 'block' : 'none';
    document.getElementById('edit-email').style.display = isEditing ? 'block' : 'none';
    document.getElementById('save-profile').style.display = isEditing ? 'block' : 'none';
    document.getElementById('edit-toggle').textContent = isEditing ? 'Cancel' : 'Edit';
  });

  document.getElementById('save-profile').addEventListener('click', async () => {
    const name = document.getElementById('edit-name').value.trim();
    const email = document.getElementById('edit-email').value.trim();
    if (!name || !email) return showToast('Fill in all fields', 'error');
    const btn = document.getElementById('save-profile');
    try {
      btn.disabled = true; btn.textContent = 'Saving...';
      await updateDoc(doc(db, 'users', currentUser.uid), { displayName: name, email });
      currentUserData.displayName = name;
      currentUserData.email = email;
      document.getElementById('display-name').textContent = name;
      document.getElementById('display-email').textContent = email;
      showToast('Profile updated!', 'success');
      document.getElementById('edit-toggle').click();
    } catch (error) {
      showToast('Update failed', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Save Changes';
    }
  });

  document.getElementById('picture-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 500 * 1024) return showToast('Image must be < 500KB', 'error');
    if (!file.type.startsWith('image/')) return showToast('Select an image', 'error');
    try {
      const base64 = await imageToBase64(file);
      document.getElementById('profile-picture').src = base64;
      await updateDoc(doc(db, 'users', currentUser.uid), { photoURL: base64 });
      currentUserData.photoURL = base64;
      showToast('Picture updated!', 'success');
    } catch (error) {
      showToast('Upload failed', 'error');
    }
  });

  document.getElementById('change-pin-btn').addEventListener('click', async () => {
    const current = document.getElementById('current-pin').value;
    const newPin = document.getElementById('profile-new-pin').value;
    const confirm = document.getElementById('confirm-pin').value;
    if (!current || !newPin || !confirm) return showToast('Fill all PIN fields', 'error');
    if (current !== currentUserData.pin) return showToast('Current PIN incorrect', 'error');
    if (!/^\d{4}$/.test(newPin)) return showToast('PIN must be 4 digits', 'error');
    if (newPin !== confirm) return showToast('PINs do not match', 'error');
    const btn = document.getElementById('change-pin-btn');
    try {
      btn.disabled = true; btn.textContent = 'Changing...';
      await updateDoc(doc(db, 'users', currentUser.uid), { pin: newPin });
      currentUserData.pin = newPin;
      showToast('PIN changed!', 'success');
      ['current-pin', 'profile-new-pin', 'confirm-pin'].forEach(id => document.getElementById(id).value = '');
    } catch (error) {
      showToast('Failed to change PIN', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Change PIN';
    }
  });
}

// ============================================
// SETTINGS
// ============================================
function initSettings() {
  const darkToggle = document.getElementById('dark-mode-setting');
  darkToggle.checked = localStorage.getItem('darkMode') === 'true';
  darkToggle.addEventListener('change', () => {
    document.body.classList.toggle('dark-mode', darkToggle.checked);
    localStorage.setItem('darkMode', darkToggle.checked);
  });

  document.getElementById('notification-toggle').addEventListener('change', (e) => {
    showToast(`Notifications ${e.target.checked ? 'enabled' : 'disabled'}`, 'info');
  });

  document.getElementById('delete-account-btn').addEventListener('click', async () => {
    if (!confirm('Delete your account permanently?')) return;
    if (!confirm('This cannot be undone. Continue?')) return;
    const btn = document.getElementById('delete-account-btn');
    try {
      btn.disabled = true; btn.textContent = 'Deleting...';
      await deleteDoc(doc(db, 'users', currentUser.uid));
      await currentUser.delete();
      showToast('Account deleted', 'success');
      setTimeout(() => location.reload(), 1500);
    } catch (error) {
      showToast('Delete failed', 'error');
      btn.disabled = false; btn.textContent = 'Delete';
    }
  });
}

// ============================================
// NAVIGATION & DARK MODE
// ============================================
function initNavigation() {
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(link.dataset.page);
    });
  });

  document.getElementById('hamburger').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('sidebar-overlay').classList.toggle('show');
  });
  document.getElementById('sidebar-overlay').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-overlay').classList.remove('show');
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await signOut(auth);
    location.reload();
  });

  const headerDarkBtn = document.getElementById('dark-mode-toggle');
  headerDarkBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('darkMode', isDark);
    headerDarkBtn.querySelector('.icon').innerHTML = `<i class="fa-solid ${isDark ? 'fa-sun' : 'fa-moon'}"></i>`;
    document.getElementById('dark-mode-setting').checked = isDark;
  });

  document.getElementById('continue-to-dashboard').addEventListener('click', () => {
    document.getElementById('account-created-modal').style.display = 'none';
    showApp();
  });
}

// ============================================
// INITIALIZE APP
// ============================================
function init() {
  if (localStorage.getItem('darkMode') === 'true') {
    document.body.classList.add('dark-mode');
  }
  initNavigation();
  initAuth();
  initSendMoney();
  initDeposit();
  initWithdraw();
  initTransactions();
  initProfile();
  initSettings();
}

document.addEventListener('DOMContentLoaded', init);
