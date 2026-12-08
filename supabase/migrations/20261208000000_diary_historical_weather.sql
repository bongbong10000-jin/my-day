alter table public.diaries
  add column historical_weather_code integer,
  add column historical_temperature_max double precision,
  add column historical_temperature_min double precision,
  add column historical_latitude double precision,
  add column historical_longitude double precision,
  add column historical_weather_fetched_at timestamptz,
  add column historical_weather_source text,
  add constraint diaries_historical_weather_complete check (
    num_nonnulls(historical_weather_code, historical_temperature_max, historical_temperature_min,
      historical_latitude, historical_longitude, historical_weather_fetched_at, historical_weather_source) = 0
    or (
      num_nulls(historical_weather_code, historical_temperature_max, historical_temperature_min,
        historical_latitude, historical_longitude, historical_weather_fetched_at, historical_weather_source) = 0
      and historical_latitude between -90 and 90
      and historical_longitude between -180 and 180
      and historical_temperature_min <= historical_temperature_max
      and historical_weather_source in ('open-meteo-archive', 'open-meteo-forecast')
    )
  );
