"use strict";

const { analyzeSymbol } = require("./_shared");

module.exports = async (req, res) => {
  try {
    const symbol = String(req.query?.symbol || "");
    const payload = await analyzeSymbol(symbol);
    res.status(200).json(payload);
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    res.status(status).json({
      error: status === 503 ? "Live data is currently unavailable for this ticker." : "Unable to generate forecast right now.",
      detail: error.message
    });
  }
};
