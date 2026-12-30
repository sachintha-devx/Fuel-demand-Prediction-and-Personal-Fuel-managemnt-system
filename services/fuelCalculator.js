const VEHICLE_EFFICIENCY = {
  Car: 12,
  Motorcycle: 40,
  'Three-wheeler': 25,
  Van: 8,
  Bus: 6,
  Truck: 5,
};

const DEMAND_SCORE = {
  Low: 1,
  Medium: 2,
  High: 3,
  'Very High': 4,
};

function calculateFuelRequired(vehicleType, distanceKm) {
  const efficiency = VEHICLE_EFFICIENCY[vehicleType] || 12;
  const requiredFuel = distanceKm / efficiency;
  return {
    vehicleType,
    distance: parseFloat(distanceKm),
    efficiency,
    requiredFuel: Math.round(requiredFuel * 100) / 100,
    unit: 'Liters',
  };
}

function getVehicleTypes() {
  return Object.keys(VEHICLE_EFFICIENCY);
}

module.exports = { calculateFuelRequired, getVehicleTypes, VEHICLE_EFFICIENCY };
