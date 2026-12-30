const DEMAND_SCORE = {
  Low: 1,
  Medium: 2,
  High: 3,
  'Very High': 4,
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getCurrentDay() {
  return DAYS[new Date().getDay()];
}

function getCurrentTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`;
}

function scoreToDemand(score) {
  if (score >= 3.5) return 'Very High';
  if (score >= 2.5) return 'High';
  if (score >= 1.5) return 'Medium';
  return 'Low';
}

function applyRuleBasedPrediction(rules, day, time, area, currentDemandLevel) {
  let maxScore = DEMAND_SCORE[currentDemandLevel] || 2;
  const matchedRules = [];

  for (const rule of rules) {
    const dayMatch = rule.day_of_week === day || rule.day_of_week === 'Any';
    const timeMatch = time >= rule.time_start && time <= rule.time_end;
    const areaMatch =
      rule.location_area === area ||
      rule.location_area === 'Negombo Town' ||
      area.includes(rule.location_area) ||
      rule.location_area.includes(area);

    if (dayMatch && timeMatch && areaMatch) {
      const ruleScore = DEMAND_SCORE[rule.demand_level] || 2;
      if (ruleScore > maxScore) {
        maxScore = ruleScore;
      }
      matchedRules.push(rule);
    }
  }

  return {
    predictedDemand: scoreToDemand(maxScore),
    demandScore: maxScore,
    matchedRules: matchedRules.map((r) => ({
      description: r.description,
      demandLevel: r.demand_level,
      timeRange: `${r.time_start} - ${r.time_end}`,
      day: r.day_of_week,
    })),
    reasoning: buildReasoning(day, time, area, matchedRules, scoreToDemand(maxScore)),
  };
}

function buildReasoning(day, time, area, matchedRules, predictedDemand) {
  const parts = [
    `Rule-based analysis for ${day} at ${time.slice(0, 5)} in ${area}.`,
  ];

  if (matchedRules.length === 0) {
    parts.push('No specific rules matched; using default demand profile.');
  } else {
    parts.push(`Matched ${matchedRules.length} prediction rule(s):`);
    matchedRules.forEach((r) => {
      parts.push(`- ${r.description} (${r.demand_level})`);
    });
  }

  parts.push(`Final predicted demand: ${predictedDemand}.`);
  return parts.join(' ');
}

function predictForAllStations(stations, rules, day, time) {
  return stations.map((station) => {
    const result = applyRuleBasedPrediction(
      rules,
      day || getCurrentDay(),
      time || getCurrentTime(),
      station.area,
      station.demand_level
    );

    return {
      stationId: station.station_id,
      stationName: station.station_name,
      location: station.location,
      area: station.area,
      currentDemandLevel: station.demand_level,
      predictedDemand: result.predictedDemand,
      reasoning: result.reasoning,
      matchedRules: result.matchedRules,
    };
  });
}

module.exports = {
  applyRuleBasedPrediction,
  predictForAllStations,
  getCurrentDay,
  getCurrentTime,
  scoreToDemand,
};
