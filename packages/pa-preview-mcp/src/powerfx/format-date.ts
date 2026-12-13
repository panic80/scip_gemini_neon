export function formatDate(d: Date, fmt: string, lang?: string): string {
  const isFR = (lang || '').toLowerCase().startsWith('fr');
  const monthsShortEN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsShortFR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const monthsLongEN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthsLongFR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const daysShortEN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const daysShortFR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const daysLongEN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const daysLongFR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return fmt.replace(/yyyy|yy|mmmm|mmm|mm|dddd|ddd|dd|\bd\b|hh|ss/gi, (tok, offset: number) => {
    switch (tok.toLowerCase()) {
      case 'yyyy': return String(d.getFullYear());
      case 'yy': return String(d.getFullYear()).slice(-2);
      case 'mmmm': return (isFR ? monthsLongFR : monthsLongEN)[d.getMonth()];
      case 'mmm': return (isFR ? monthsShortFR : monthsShortEN)[d.getMonth()];
      case 'mm': {
        // In a Power Fx time, mm follows hours or precedes seconds, with or without a colon.
        const minutes = /hh?:?$/i.test(fmt.slice(0, offset)) || /^:?ss?/i.test(fmt.slice(offset + 2));
        return pad2(minutes ? d.getMinutes() : d.getMonth() + 1);
      }
      case 'dddd': return (isFR ? daysLongFR : daysLongEN)[d.getDay()];
      case 'ddd': return (isFR ? daysShortFR : daysShortEN)[d.getDay()];
      case 'dd': return pad2(d.getDate());
      case 'd': return String(d.getDate());
      case 'hh': return pad2(d.getHours());
      case 'ss': return pad2(d.getSeconds());
      default: return tok;
    }
  });
}
