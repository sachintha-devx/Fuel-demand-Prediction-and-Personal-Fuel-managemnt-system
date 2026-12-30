class EmailDeliveryError extends Error {
  constructor(publicMessage, code = 'provider') {
    super(publicMessage);
    this.name = 'EmailDeliveryError';
    this.publicMessage = publicMessage;
    this.code = code;
  }
}

class AuthFlowError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'AuthFlowError';
    this.statusCode = statusCode;
  }
}

module.exports = { EmailDeliveryError, AuthFlowError };
