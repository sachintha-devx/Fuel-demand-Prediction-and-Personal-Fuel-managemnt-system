const { getVehicleTypes } = require('./fuelCalculator');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function validateEmail(email) {
  if (typeof email !== 'string') return 'A valid email address is required.';
  const value = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value.length > 150) {
    return 'A valid email address is required.';
  }
  return null;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (password.length > 72) {
    return 'Password must be 72 characters or fewer.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

function validateRegistration(body = {}) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = body.password;
  const confirmPassword = body.confirmPassword;
  const vehicleType = typeof body.vehicleType === 'string' && body.vehicleType.trim()
    ? body.vehicleType.trim()
    : '';

  if (!name || !email || !password || !confirmPassword || !vehicleType) {
    return { error: 'Name, email, password, confirm password, and vehicle type are required.' };
  }
  if (name.length > 100) {
    return { error: 'Name must be 100 characters or fewer.' };
  }
  const emailError = validateEmail(email);
  if (emailError) return { error: emailError };
  if (password !== confirmPassword) {
    return { error: 'Password and confirmation password do not match.' };
  }
  const passwordError = validatePassword(password);
  if (passwordError) return { error: passwordError };
  if (!getVehicleTypes().includes(vehicleType)) {
    return { error: 'Select a supported vehicle type.' };
  }

  return {
    value: {
      name,
      email,
      password,
      vehicleType,
    },
  };
}

function normalizePredictionInput(body = {}) {
  const day = typeof body.day === 'string' ? body.day.trim() : '';
  const rawTime = typeof body.time === 'string' ? body.time.trim() : '';
  if (!DAYS.includes(day)) {
    return { error: 'A valid day is required.' };
  }
  const match = rawTime.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) {
    return { error: 'A valid time is required.' };
  }
  return {
    value: {
      day,
      time: `${match[1]}:${match[2]}:${match[3] || '00'}`,
    },
  };
}

module.exports = {
  DAYS,
  validateEmail,
  validatePassword,
  validateRegistration,
  normalizePredictionInput,
};
