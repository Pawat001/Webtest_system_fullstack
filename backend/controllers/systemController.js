const systemService = require('../services/systemService');

function extractReqMeta(req) {
  return {
    ipAddress: req.ip || (req.socket && req.socket.remoteAddress) || null,
    userAgent: req.get('user-agent') || ''
  };
}

function healthCheck(req, res) {
  res.json({
    status: 'ok',
    service: 'evaluation-audit-fullstack-rbac',
    timestamp: new Date().toISOString()
  });
}

function getSystemRules(req, res, next) {
  try {
    res.json({ rules: systemService.getPublicSystemRules() });
  } catch (err) {
    next(err);
  }
}

function login(req, res, next) {
  try {
    const result = systemService.loginUser(req.body || {}, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function logout(req, res, next) {
  try {
    const result = systemService.logoutUser(
      req.currentUser,
      req.authSessionTokenHash,
      extractReqMeta(req)
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function listUsers(req, res, next) {
  try {
    res.json(systemService.listUserAccounts());
  } catch (err) {
    next(err);
  }
}

function createUser(req, res, next) {
  try {
    res.status(201).json(systemService.createUserAccount(req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function updateUserAccount(req, res, next) {
  try {
    const result = systemService.updateUserAccount(
      req.params.uid,
      req.body || {},
      req.currentUser,
      extractReqMeta(req),
      req.authSessionTokenHash
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function deleteUserAccount(req, res, next) {
  try {
    res.json(systemService.deleteUserAccount(req.params.uid, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function updateProfile(req, res, next) {
  try {
    const result = systemService.updateUserProfile(req.params.uid, req.body || {}, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function listTopics(req, res, next) {
  try {
    res.json(systemService.getTopics());
  } catch (err) {
    next(err);
  }
}

function addTopic(req, res, next) {
  try {
    const result = systemService.createTopic(req.body, req.currentUser, extractReqMeta(req));
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

function submitTopicRequest(req, res, next) {
  try {
    const result = systemService.requestNewTopic(req.body, req.currentUser, extractReqMeta(req));
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

function getTopicRequests(req, res, next) {
  try {
    res.json(systemService.listTopicRequests(req.currentUser));
  } catch (err) {
    next(err);
  }
}

function handleTopicRequestReview(req, res, next) {
  try {
    const result = systemService.reviewTopicRequest(req.params.id, req.body, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function editTopic(req, res, next) {
  try {
    const result = systemService.updateTopic(req.params.id, req.body, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function removeTopic(req, res, next) {
  try {
    const result = systemService.deleteTopic(req.params.id, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function getData(req, res, next) {
  try {
    res.json(systemService.getDashboardData(req.currentUser));
  } catch (err) {
    next(err);
  }
}

function createEvaluation(req, res, next) {
  try {
    const result = systemService.submitEvaluation(req.body, req.currentUser, extractReqMeta(req));
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

function resetEvaluations(req, res, next) {
  try {
    const result = systemService.resetAllEvaluations(req.body || {}, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

function logReportExport(req, res, next) {
  try {
    const result = systemService.recordReportExport(req.body, req.currentUser, extractReqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  healthCheck,
  getSystemRules,
  login,
  logout,
  listUsers,
  createUser,
  updateUserAccount,
  deleteUserAccount,
  updateProfile,
  listTopics,
  addTopic,
  submitTopicRequest,
  getTopicRequests,
  handleTopicRequestReview,
  editTopic,
  removeTopic,
  getData,
  createEvaluation,
  resetEvaluations,
  logReportExport
};
