// The forge: the viewer's layers (the ones the panel switches on and off). No engine: the viewer and the panel use them.
/** Layers the panel switches on and off: [key, text]. The annotation ones are also switched off with "Annotations". */
export const LAYERS = [
  ["structure", "Rooms and doors"], ["pieces", "Shape pieces"], ["props", "Props"], ["figures", "Figures"], ["loot", "Loot"],
  ["names", "Names"], ["path", "Main path"], ["loops", "Loops"], ["graph", "Passages between rooms"], ["views", "Views"], ["fights", "Fights"], ["lights", "Lights"], ["surroundings", "Surroundings"], ["detail", "Masonry detail"], ["faults", "Fault marks"],
];
export const ANNOTATION_LAYERS = new Set(["names", "path", "loops", "graph", "views", "fights", "faults"]);
