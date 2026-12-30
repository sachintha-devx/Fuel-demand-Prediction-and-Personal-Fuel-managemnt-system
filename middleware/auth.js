function establishSession(req, user) {
  return new Promise((resolve, reject) => {
    const apply = () => {
      req.session.userId = user.user_id ?? user.id;
      req.session.role = user.role;
      req.session.name = user.name;
      req.session.stationId = user.station_id ?? user.stationId ?? null;
      resolve();
    };

    if (req.session && typeof req.session.regenerate === 'function') {
      req.session.regenerate((err) => {
        if (err) reject(err);
        else apply();
      });
      return;
    }
    apply();
  });
}

function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.session.role)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole, establishSession };
