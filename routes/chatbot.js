const express = require('express');
const pool = require('../config/db');

const router = express.Router();

router.post('/query', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const [knowledge] = await pool.query('SELECT * FROM chatbot_knowledge');
    const lowerMessage = message.toLowerCase();

    let bestMatch = null;
    let bestScore = 0;

    for (const entry of knowledge) {
      const pattern = entry.question_pattern.toLowerCase();
      const words = pattern.split(/\s+/);
      let score = 0;
      for (const word of words) {
        if (lowerMessage.includes(word)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        bestMatch = entry;
      }
    }

    if (bestMatch && bestScore > 0) {
      return res.json({
        answer: bestMatch.answer,
        category: bestMatch.category,
        matched: bestMatch.question_pattern,
      });
    }

    res.json({
      answer:
        'I can help with fuel demand predictions, queue information, fuel calculations, and station recommendations in Negombo. Try asking about queues, best times to visit, or how to calculate fuel requirements.',
      category: 'General',
      matched: null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
