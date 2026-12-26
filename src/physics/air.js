// Air properties, visibility and raindrops.
export const G = 9.81;
export const satVapour = (T) => 610.8 * Math.exp((17.27 * T) / (T + 237.3)); // Pa, Tetens
export function airDensity(T, rh, p = 101325) {
  const e = rh * satVapour(T), K = T + 273.15;
  return (p - e) / (287.05 * K) + e / (461.5 * K);
}

/** Koschmieder: visibility is where contrast falls to 2 percent. */
export const betaFromVisibility = (metres) => 3.912 / metres;
/** Extinction by rain per metre (Shettle), rate in mm/h. */
export const betaFromRain = (R) => (R > 0 ? 0.365e-3 * Math.pow(R, 0.63) : 0);

/** Fall speed in m/s of a drop of diameter D mm (Atlas et al. 1973). */
export const terminalVelocity = (D) => Math.max(0.1, 9.65 - 10.3 * Math.exp(-0.6 * D));

/** Marshall-Palmer drop sizes. */
export const mpLambda = (R) => 4.1 * Math.pow(Math.max(R, 0.05), -0.21);       // per mm
export const dropConcentration = (R, Dmin = 0.5) =>                            // drops per m3 above Dmin
  R <= 0 ? 0 : (8000 / mpLambda(R)) * Math.exp(-mpLambda(R) * Dmin);
/** Random diameter in mm, weighted by how many drops actually reach the ground. */
export function sampleDrop(R, rnd = Math.random, Dmin = 0.5, Dmax = 5.5) {
  const L = mpLambda(R), top = Math.exp(-L * (Dmax - Dmin));
  for (let i = 0; i < 50; i++) {
    const D = Dmin - Math.log(1 - rnd() * (1 - top)) / L;
    if (rnd() < terminalVelocity(D) / 9.3) return D;
  }
  return Dmin;
}
