// Where the tracks are, for weather. IMSA events name the track; NASCAR's schedule gives its
// own track id (NASCAR's track list has no coordinates).

export interface Venue {
  name: string;
  lat: number;
  lon: number;
  nascarId?: number;
}

const venue = (name: string, lat: number, lon: number, nascarId?: number): Venue => ({ name, lat, lon, nascarId });

export const venues: readonly Venue[] = [
  venue('Darlington Raceway', 34.295, -79.906, 4),
  venue('Bristol Motor Speedway', 36.516, -82.257, 14),
  venue('Martinsville Speedway', 36.634, -79.852, 22),
  venue('Richmond Raceway', 37.592, -77.420, 26),
  venue('Chicagoland Speedway', 41.475, -88.057, 39),
  venue('Homestead-Miami Speedway', 25.452, -80.409, 40),
  venue('Kansas Speedway', 39.116, -94.831, 41),
  venue('Las Vegas Motor Speedway', 36.272, -115.010, 42),
  venue('Texas Motor Speedway', 33.037, -97.282, 43),
  venue('World Wide Technology Raceway', 38.650, -90.135, 45),
  venue('Lucas Oil Indianapolis Raceway Park', 39.812, -86.340, 47),
  venue('Nashville Superspeedway', 36.046, -86.410, 52),
  venue('Talladega Superspeedway', 33.569, -86.066, 82),
  venue('Phoenix Raceway', 33.375, -112.311, 84),
  venue('Sonoma Raceway', 38.161, -122.455, 99),
  venue('Dover Motor Speedway', 39.190, -75.530, 103),
  venue('Daytona International Speedway', 29.186, -81.071, 105),
  venue('Atlanta Motor Speedway', 33.383, -84.318, 111),
  venue('Indianapolis Motor Speedway', 39.795, -86.235, 123),
  venue('Michigan International Speedway', 42.067, -84.242, 133),
  venue('New Hampshire Motor Speedway', 43.363, -71.461, 138),
  venue('Watkins Glen International', 42.337, -76.927, 157),
  venue('Bowman Gray Stadium', 36.084, -80.222, 159),
  venue('Charlotte Motor Speedway', 35.352, -80.683, 162),
  venue('Rockingham Speedway', 34.974, -79.610, 175),
  venue('North Wilkesboro Speedway', 36.143, -81.073, 177),
  venue('Pocono Raceway', 41.055, -75.511, 198),
  venue('Iowa Speedway', 41.678, -93.013, 206),
  // Bowmanville, Ontario, Canada.
  venue('Canadian Tire Motorsport Park', 44.048, -78.677, 209),
  venue('Circuit of The Americas', 30.133, -97.641, 214),
  venue('Lime Rock Park', 41.928, -73.383, 220),
  venue('San Diego Street Course', 32.700, -117.205, 221),
  venue('Grand Prix of St. Petersburg', 27.766, -82.633, 222),
  venue('Sebring International Raceway', 27.455, -81.348),
  venue('Long Beach Street Circuit', 33.764, -118.190),
  venue('WeatherTech Raceway Laguna Seca', 36.584, -121.753),
  venue('Detroit Street Circuit', 42.330, -83.043),
  venue('Road America', 43.798, -87.994),
  venue('VIRginia International Raceway', 36.560, -79.204),
  venue('Michelin Raceway Road Atlanta', 34.146, -83.817),
];

export const venueByName = (name: string) => venues.find((v) => v.name === name);
export const venueByNascarId = (id: number) => venues.find((v) => v.nascarId === id);
