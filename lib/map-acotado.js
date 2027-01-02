// Map con tope de tamaño. Cuando se pasa el tope, borra la entrada mas vieja.
// Sirve para cachés que viven todo el proceso (searchHistory, cooldowns, etc.)
// y evita que crezcan sin limite en un bot que corre semanas.
export class MapAcotado extends Map {
  constructor(maximo = 1000) {
    super()
    this.maximo = Math.max(1, Number(maximo) || 1000)
  }

  set(clave, valor) {
    if (this.has(clave)) this.delete(clave)
    super.set(clave, valor)
    while (this.size > this.maximo) {
      const masVieja = this.keys().next().value
      if (masVieja === undefined) break
      this.delete(masVieja)
    }
    return this
  }
}
