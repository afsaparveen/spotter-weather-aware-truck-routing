
"""Weather-aware truck route analysis API."""

from datetime import datetime, timedelta, timezone
import math
import requests
from django.core.cache import cache
import hashlib
import json
from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework import status

from .risk import classify_weather, rank_route


WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'


# Calculate distance between two coordinates in miles.
def haversine_miles(a, b):
    lon1, lat1 = a
    lon2, lat2 = b

    radius = 3958.7613

    p1 = math.radians(lat1)
    p2 = math.radians(lat2)

    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)

    x = (
        math.sin(dp / 2) ** 2
        + math.cos(p1) * math.cos(p2)
        * math.sin(dl / 2) ** 2
    )

    return 2 * radius * math.asin(math.sqrt(x))


# Find the coordinate at a specific distance along a route.
def point_at_distance(coords, cumulative, target):

    for i in range(1, len(cumulative)):

        if cumulative[i] >= target:

            span = cumulative[i] - cumulative[i - 1]

            ratio = (
                0 if span == 0
                else (target - cumulative[i - 1]) / span
            )

            a = coords[i - 1]
            b = coords[i]

            return [
                a[0] + (b[0] - a[0]) * ratio,
                a[1] + (b[1] - a[1]) * ratio
            ]

    return coords[-1]


# Retrieve weather for all route checkpoints.
def fetch_weather(points, times):

    cache_data = {
        "points": [
            [round(p[0], 4), round(p[1], 4)]
            for p in points
        ],
        "times": [
            t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:00")
            for t in times
        ]
    }

    cache_key = "weather_" + hashlib.md5(
        json.dumps(cache_data, sort_keys=True).encode()
    ).hexdigest()

    cached_weather = cache.get(cache_key)

    if cached_weather is not None:
        return cached_weather

    lats = ",".join(str(p[1]) for p in points)
    lons = ",".join(str(p[0]) for p in points)

    params = {
        "latitude": lats,
        "longitude": lons,
        "hourly": "wind_speed_10m,precipitation,rain,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "snowfall_unit": "inch",
        "forecast_days": 3,
        "timezone": "UTC"
    }

    response = requests.get(
        WEATHER_URL,
        params=params,
        timeout=25
    )

    response.raise_for_status()

    payload = response.json()

    datasets = payload if isinstance(payload, list) else [payload]

    output = []

    for i, dataset in enumerate(datasets):

        hourly = dataset.get("hourly", {})
        stamps = hourly.get("time", [])

        if not stamps:
            raise ValueError("Weather provider returned no hourly forecast.")

        target = cache_data["times"][i]

        idx = min(
            range(len(stamps)),
            key=lambda j: abs(
                datetime.fromisoformat(stamps[j])
                - datetime.fromisoformat(target)
            )
        )

        output.append({
            key: (hourly.get(key) or [0])[idx] or 0
            for key in [
                "wind_speed_10m",
                "rain",
                "snowfall",
                "precipitation"
            ]
        })

    cache.set(cache_key, output, timeout=600)

    return output

    lats = ','.join(
        str(round(p[1], 5)) for p in points
    )

    lons = ','.join(
        str(round(p[0], 5)) for p in points
    )

    params = {
        'latitude': lats,
        'longitude': lons,
        'hourly': 'wind_speed_10m,precipitation,rain,snowfall',
        'wind_speed_unit': 'mph',
        'precipitation_unit': 'inch',
        'snowfall_unit': 'inch',
        'forecast_days': 3,
        'timezone': 'UTC'
    }

    response = requests.get(
        WEATHER_URL,
        params=params,
        timeout=25
    )

    response.raise_for_status()

    payload = response.json()

    datasets = (
        payload if isinstance(payload, list)
        else [payload]
    )

    output = []

    for i, dataset in enumerate(datasets):

        hourly = dataset.get('hourly', {})

        stamps = hourly.get('time', [])

        if not stamps:
            raise ValueError(
                'Weather provider returned no hourly forecast.'
            )

        target = (
            times[i]
            .astimezone(timezone.utc)
            .replace(tzinfo=None)
            .strftime('%Y-%m-%dT%H:00')
        )

        idx = min(
            range(len(stamps)),
            key=lambda j: abs(
                datetime.fromisoformat(stamps[j])
                - datetime.fromisoformat(target)
            )
        )

        output.append({
            key: (hourly.get(key) or [0])[idx] or 0
            for key in [
                'wind_speed_10m',
                'rain',
                'snowfall',
                'precipitation'
            ]
        })

    return output


# Health check endpoint.
@api_view(['GET'])
def health(request):

    return Response({
        'status': 'ok',
        'service': 'Spotter weather routing API'
    })


# Analyze route alternatives and recommend the safest route.
@api_view(['POST'])
def analyze_routes(request):

    data = request.data

    routes = data.get('routes', [])

    try:

        load_lb = float(data['loadWeight'])

        interval = int(
            data.get('intervalMiles', 25)
        )

        departure = datetime.fromisoformat(
            data['departureTime'].replace('Z', '+00:00')
        )

        if departure.tzinfo is None:
            departure = departure.replace(
                tzinfo=timezone.utc
            )

        if not math.isfinite(load_lb) or load_lb < 0:
            raise ValueError('Invalid load weight.')

        if interval not in [10, 25, 50]:
            raise ValueError(
                'Checkpoint interval must be 10, 25 or 50 miles.'
            )

        if not routes:
            raise ValueError(
                'At least one route is required.'
            )

        analyzed = []

        for route_index, route in enumerate(routes):

            coords = route['coordinates']

            if len(coords) < 2:
                continue

            # Calculate cumulative route distance.
            cumulative = [0.0]

            for i in range(1, len(coords)):

                distance = haversine_miles(
                    coords[i - 1],
                    coords[i]
                )

                cumulative.append(
                    cumulative[-1] + distance
                )

            total = cumulative[-1]

            if total <= 0:
                continue

            duration = float(route['durationSeconds'])

            if not math.isfinite(duration) or duration <= 0:
                raise ValueError(
                    'Invalid route duration.'
                )

            # Generate checkpoints.
            targets = []
            distance = min(float(interval), total)

            while True:

                targets.append(distance)

                if distance >= total:
                    break

                distance = min(
                    distance + interval,
                    total
                )

            checkpoints = []

            for distance in targets:

                ratio = distance / total

                eta = departure + timedelta(
                    seconds=duration * ratio
                )

                checkpoints.append({
                    'distance_miles': round(distance, 2),
                    'coordinates': point_at_distance(
                        coords,
                        cumulative,
                        distance
                    ),
                    'eta': eta
                })

            # Retrieve weather data.
            weather = fetch_weather(
                [c['coordinates'] for c in checkpoints],
                [c['eta'] for c in checkpoints]
            )

            severe = 0.0
            high = 0.0
            moderate = 0.0

            risk_sum = 0

            # Calculate weather and load risk.
            for i, checkpoint in enumerate(checkpoints):

                w = weather[i]

                wind = float(w['wind_speed_10m'])
                rain = float(w.get('rain', 0))
                snow = float(w.get('snowfall', 0))

                risk = classify_weather(
                    wind,
                    rain,
                    snow,
                    load_lb
                )

                checkpoint.update({
                    'wind_mph': round(wind, 1),
                    'rain_in_hr': round(rain, 3),
                    'snow_in_hr': round(snow, 3),
                    'risk': risk['level'],
                    'risk_severity': risk['severity'],
                    'risk_drivers': risk['drivers']
                })

                risk_sum += risk['severity']

            # Calculate approximate risk miles.
            previous = 0.0

            for checkpoint in checkpoints:

                segment = (
                    checkpoint['distance_miles']
                    - previous
                )

                previous = checkpoint['distance_miles']

                severity = checkpoint['risk_severity']

                if severity == 3:
                    severe += segment

                elif severity == 2:
                    high += segment

                elif severity == 1:
                    moderate += segment

            analyzed.append({

                'id': route.get(
                    'id',
                    f'route-{route_index + 1}'
                ),

                'name': route.get(
                    'name',
                    f'Route {route_index + 1}'
                ),

                'coordinates': coords,

                'distance_miles': round(
                    float(route['distanceMiles']), 1
                ),

                'duration_seconds': int(duration),

                'severe_miles': round(severe, 2),

                'high_miles': round(high, 2),

                'moderate_miles': round(moderate, 2),

                'average_risk': round(
                    risk_sum / len(checkpoints), 3
                ),

                'checkpoints': checkpoints,

                'no_travel': any(
                    c['risk_severity'] == 4
                    for c in checkpoints
                )
            })

        if not analyzed:
            raise ValueError(
                'No valid routes could be analyzed.'
            )

        # Rank routes according to assessment priorities.
        analyzed.sort(key=rank_route)

        for i, route in enumerate(analyzed):
            route['rank'] = i + 1

        # IMPORTANT:
        # Never recommend a route containing No Travel conditions.
        safe_routes = [
            route for route in analyzed
            if not route['no_travel']
        ]

        if safe_routes:

            best_route = min(
                safe_routes,
                key=rank_route
            )

            recommended = best_route['id']

            recommendation_note = (
                'Recommended route selected using '
                'severe miles, high miles, average risk '
                'and travel time.'
            )

        else:

            recommended = None

            recommendation_note = (
                'No safe route available. '
                'All routes contain No Travel conditions. '
                'Do not proceed.'
            )

        return Response({

            'routes': analyzed,

            'recommendedRouteId': recommended,

            'recommendationNote': recommendation_note

        })

    except (KeyError, TypeError, ValueError) as exc:

        return Response(
            {'error': str(exc)},
            status=status.HTTP_400_BAD_REQUEST
        )

    except requests.RequestException as exc:

        return Response(
            {
                'error': f'Weather service unavailable: {exc}'
            },
            status=status.HTTP_502_BAD_GATEWAY
        )
