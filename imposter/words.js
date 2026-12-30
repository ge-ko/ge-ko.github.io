/* The secret words, by category. Popular UK English. */
(function (root) {
  'use strict';
  const LIST = {
    'Food and drink': 'biscuit, crisps, chips, cuppa, scone, crumpet, marmite, Yorkshire pudding, Sunday roast, full English breakfast, fish and chips, pork pie, black pudding, shepherd\'s pie, toad in the hole, Bakewell tart, shortbread, clotted cream, trifle, gravy, brown sauce, squash, Scotch egg, Cornish pasty, bangers and mash, apple crumble, custard, chip shop, pub lunch, Victoria sponge, sausage roll, pickled onion',
    'Home': 'loo, telly, postbox, wheelie bin, boiler, airing cupboard, kettle, hoover, washing line, garden shed, conservatory, semi-detached house, terraced house, loft conversion, double glazing, tumble dryer, ironing board, clothes horse, radiator, telly licence, teapot',
    'Clothes and weather': 'brolly, wellies, jumper, trainers, mac, bobble hat, woolly, plimsolls, anorak, drizzle, gale, heatwave, fog, thunderstorm',
    'Out and about': 'pub, chippy, corner shop, high street, car park, motorway services, roundabout, zebra crossing, bus stop, the tube, double-decker bus, black cab, level crossing, seaside pier, village green, allotment, market town, village hall, market stall, bus shelter',
    'Celebrations': 'bank holiday, bonfire night, Boxing Day, pancake day, cream tea, afternoon tea, Christmas cracker, pantomime, carol singing, summer fete, pub quiz, car boot sale, Guy Fawkes, Easter egg, harvest festival, morris dancing',
    'Sport': 'football match, Sunday league, cricket, darts, snooker, Wimbledon, penalty shootout, rugby',
    'Countryside': 'hedgehog, badger, fox, sheep, cow, seagull, pigeon, robin, squirrel, stile, kissing gate, hedgerow, village pond, thatched roof, dry stone wall',
    'School and work': 'school run, packed lunch, tea trolley, nativity play, PE kit, dinner lady, half term, inset day, sports day, parents\' evening',
    'Slang': 'knackered, dodgy, cheeky, faff, numpty, chuffed, gutted, wonky, bits and bobs, quid, tenner, fiver, gobsmacked, peckish, naff, jammy'
  };
  const WORDS = [];
  for (const category in LIST) for (const word of LIST[category].split(', ')) WORDS.push({ word, category });
  if (typeof module !== 'undefined' && module.exports) module.exports = WORDS;
  else root.ImposterWords = WORDS;
})(this);
