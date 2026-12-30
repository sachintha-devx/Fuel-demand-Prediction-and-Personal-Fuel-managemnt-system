const express = require('express');
const axios = require('axios');

const router = express.Router();

router.get('/', async (req, res) => {
  try {

    const response = await axios.get(
      'https://api.open-meteo.com/v1/forecast?latitude=7.2083&longitude=79.8358&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m'
    );

    res.json(response.data.current);

  } catch (err) {

    res.status(500).json({
      error: 'Unable to fetch weather'
    });

  }
});

module.exports = router;