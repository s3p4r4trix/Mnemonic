export interface Tile {
  id: number;
  lit: boolean;
  decoy?: boolean;
  selectedByPlayer: boolean;
  isCorrectAndClicked?: boolean;
  isCorrectAndNotClicked?: boolean;
  isIncorrectAndClicked?: boolean;
  sequenceOrder?: number;
}
