import { ColorRepresentation } from "three";

/**
 * definition of properties for the GraticuleComponent
 *
 * @author deprojected
 * @since 07.09.2023
 */
export interface IGraticuleProps {

    instant: number;
    degS: number;
    offH: number;
    opacity: number;
    /**
     * day color of the primary grid, defaults to white
     */
    color?: ColorRepresentation;
    /**
     * night color of the primary grid, defaults to the day color times a night factor
     */
    nightColor?: ColorRepresentation;
    /**
     * spacing of the primary grid in degrees, defaults to 15
     */
    gridIncrPrimary?: number;
    /**
     * spacing of the secondary grid in degrees, defaults to 5, should divide gridIncrPrimary
     */
    gridIncrSecondary?: number;
    /**
     * brightness of the secondary grid relative to the primary grid, defaults to 0.5
     */
    secondaryFactor?: number;

}
