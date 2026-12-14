// International unit conversion utilities

export const IMPERIAL_COUNTRIES = ['us', 'lr', 'mm'];

export function getUnitSystem(countryCode) {
  return IMPERIAL_COUNTRIES.includes(
    String(countryCode || '').toLowerCase()
  )
    ? 'imperial'
    : 'metric';
}

// Weight conversions
export function kgToLb(kg) {
  return Number(kg) * 2.2046226218;
}

export function lbToKg(lb) {
  return Number(lb) / 2.2046226218;
}

// Distance conversions
export function milesToKm(miles) {
  return Number(miles) * 1.609344;
}

export function kmToMiles(km) {
  return Number(km) / 1.609344;
}

// Wind speed conversions
export function mphToKmh(mph) {
  return Number(mph) * 1.609344;
}

// Rain and snowfall rate conversions
export function inchesToMm(inches) {
  return Number(inches) * 25.4;
}

// Display helpers
export function formatDistance(miles, system) {
  if (system === 'metric') {
    return `${milesToKm(miles).toFixed(1)} km`;
  }

  return `${Number(miles).toFixed(1)} mi`;
}

export function formatWeight(value, system) {
  if (system === 'metric') {
    return `${Number(value).toLocaleString(undefined, {
      maximumFractionDigits: 0
    })} kg`;
  }

  return `${Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 0
  })} lb`;
}

export function formatWind(mph, system) {
  if (system === 'metric') {
    return `${mphToKmh(mph).toFixed(1)} km/h`;
  }

  return `${Number(mph).toFixed(1)} mph`;
}

export function formatPrecipitation(inches, system) {
  if (system === 'metric') {
    return `${inchesToMm(inches).toFixed(2)} mm/hr`;
  }

  return `${Number(inches).toFixed(3)} in/hr`;
}

export function formatCheckpointInterval(miles, system) {
  if (system === 'metric') {
    return `${milesToKm(miles).toFixed(1)} km`;
  }

  return `${miles} mi`;
}
