"""Assessment-specific weather and load risk rules."""
LEVELS = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

# Return severity index: 0 Low, 1 Moderate, 2 High, 3 Severe, 4 No Travel.
def classify_weather(wind_mph, rain_in_hr, snow_in_hr, load_lb):
    wind = 0 if wind_mph < 25 else 1 if wind_mph < 35 else 2 if wind_mph < 45 else 3 if wind_mph < 55 else 4
    rain = 0 if rain_in_hr < 0.10 else 1 if rain_in_hr <= 0.25 else 2 if rain_in_hr <= 0.50 else 3 if rain_in_hr <= 1.00 else 4
    snow = 0 if snow_in_hr < 0.5 else 1 if snow_in_hr <= 1.0 else 2 if snow_in_hr <= 2.0 else 3 if snow_in_hr <= 3.0 else 4
    # Load-specific wind rules from the assessment.
    if wind_mph >= 55 or (45 <= wind_mph < 55 and load_lb > 30000):
        wind = 4
    elif 35 <= wind_mph < 45 and load_lb > 40000:
        wind = max(wind, 3)
    severity = max(wind, rain, snow)
    return {'level': LEVELS[severity], 'severity': severity,
            'drivers': [name for name, value in [('Wind', wind), ('Rain', rain), ('Snow', snow)] if value == severity]}

def rank_route(route):
    # Lexicographic order follows the assessment's exact preference order.
    return (route['severe_miles'], route['high_miles'], route['average_risk'], route['duration_seconds'])
