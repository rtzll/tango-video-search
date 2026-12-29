import type { PreviewFilters } from "../../app/preview";
import ariadna from "./7HfsMwIQKbE.jpg?inline";
import clarisa from "./idl8ggxu9qs.jpg?inline";
import agustina from "./L2hi6Odx_DI.jpg?inline";
import stephanie from "./l_6uv1-y4Fw.jpg?inline";
import vanesa from "./n1BxbeTL6NE.jpg?inline";
import lorena from "./OKw0VH-CxiY.jpg?inline";
import paula from "./OucrHYWhHqE.jpg?inline";
import roxana from "./v69mtaucCAo.jpg?inline";
import noelia from "./WwRlL689PCk.jpg?inline";
import juana from "./xcKGgM_eeOQ.jpg?inline";

// Use catalog spellings. Source links, frame times and licenses are in the README.
export const portraits = [
	{
		dancers: ["Juana Sepulveda", "Chicho Frumboli"],
		image: juana,
		video: "xcKGgM_eeOQ",
		author: "Alejandro Rumolino",
	},
	{
		dancers: ["Clarisa Aragon", "Jonathan Saavedra"],
		image: clarisa,
		video: "idl8ggxu9qs",
		author: "Dancershape",
	},
	{
		dancers: ["Ariadna Naveira", "Fernando Sanchez"],
		image: ariadna,
		video: "7HfsMwIQKbE",
		author: "Alejandro Rumolino",
	},
	{
		dancers: ["Agustina Piaggio", "Carlitos Espinoza"],
		image: agustina,
		video: "L2hi6Odx_DI",
		author: "Alejandro Rumolino",
	},
	{
		dancers: ["Carlitos Espinoza", "Noelia Hurtado"],
		image: noelia,
		video: "WwRlL689PCk",
		author: "Diego Tomasevic",
	},
	{
		dancers: ["Vanesa Villalba", "Facundo Pinero"],
		image: vanesa,
		video: "n1BxbeTL6NE",
		author: "Alejandro Rumolino",
	},
	{
		dancers: ["Lorena Tarantino", "Gianpiero Galdi"],
		image: lorena,
		video: "OKw0VH-CxiY",
		author: "Alejandro Rumolino",
	},
	{
		dancers: ["Fausto Carpino", "Stephanie Fesneau"],
		image: stephanie,
		video: "l_6uv1-y4Fw",
		author: "Tango en Video",
	},
	{
		dancers: ["Roxana Suarez", "Sebastian Achaval"],
		image: roxana,
		video: "v69mtaucCAo",
		author: "SergLit",
	},
	{
		dancers: ["Paula Tejeda", "Lucas Carrizo"],
		image: paula,
		video: "OucrHYWhHqE",
		author: "ZeGhostbear",
	},
] as const;

export function portraitFor({ dancer1, dancer2 }: PreviewFilters) {
	return portraits.find(
		({ dancers: [a, b] }) => (a === dancer1 && b === dancer2) || (a === dancer2 && b === dancer1),
	);
}
