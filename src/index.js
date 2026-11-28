'use strict';

const { FlagStore } = require('./store');
const { evaluate, evaluateMany } = require('./evaluator');
const { bucketFor } = require('./hash');

module.exports = { FlagStore, evaluate, evaluateMany, bucketFor };
