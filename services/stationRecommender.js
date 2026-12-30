const DEMAND_SCORE = {
  Low: 1,
  Medium: 2,
  High: 3,
  'Very High': 4,
};

function calculateStationScore(station, prediction) {
  const queueLength = station.queue_length || 0;
  const waitTime = station.wait_time_minutes || 0;

  const demandLevel =
    prediction?.predictedDemand || station.demand_level;

  const demandScore = DEMAND_SCORE[demandLevel] || 2;

  // Higher demand = bigger penalty
  const demandPenalty = demandScore * 10;

  // Queue and waiting also affect score
  const queuePenalty = queueLength * 1.5;
  const waitPenalty = waitTime * 1;

  const fuelPenalty = station.fuel_available ? 0 : 1000;

  return (
    demandPenalty +
    queuePenalty +
    waitPenalty +
    fuelPenalty
  );
}

function recommendStations(stationsWithPredictions, limit = 5) {
  const scored = stationsWithPredictions
    .filter((s) => s.fuel_available !== 0)
    .map((station) => {
      const prediction = station.prediction;
      const score = calculateStationScore(station, prediction);

      return {
        stationId: station.station_id,
        stationName: station.station_name,
        location: station.location,
        area: station.area,
        demandLevel: station.demand_level,
        predictedDemand: prediction?.predictedDemand || station.demand_level,
        queueLength: station.queue_length || 0,
        waitTimeMinutes: station.wait_time_minutes || 0,
        operatingHours: station.operating_hours,
        fuelAvailable: !!station.fuel_available,
        recommendationScore: Math.round(score * 10) / 10,
        crowdLevel:
          (station.queue_length || 0) <= 5
            ? 'Low Crowd'
            : (station.queue_length || 0) <= 15
              ? 'Moderate Crowd'
              : 'High Crowd',
        reasoning: buildRecommendationReason(station, prediction),
      };
    })
    .sort((a, b) => a.recommendationScore - b.recommendationScore);

  return scored.slice(0, limit).map((s, index) => ({
    ...s,
    rank: index + 1,
    isTopRecommendation: index === 0,
  }));
}

function buildRecommendationReason(station, prediction) {
  const parts = [];
  parts.push(`Queue: ${station.queue_length || 0} vehicles (${station.wait_time_minutes || 0} min wait).`);
  parts.push(`Predicted demand: ${prediction?.predictedDemand || station.demand_level}.`);
  if ((station.queue_length || 0) <= 5) {
    parts.push('This station currently has a shorter queue.');
  }
  return parts.join(' ');
}

module.exports = { recommendStations, calculateStationScore, DEMAND_SCORE };
