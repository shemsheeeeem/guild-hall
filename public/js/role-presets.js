// Hall-flavored starting points for a new adventurer. Matthew can edit both fields after.
(function (root) {
  'use strict';
  const ROLE_PRESETS = [
    { id: 'researcher', name: 'Researcher / fact-checker', role: 'Researcher / fact-checker', duty: 'Check the claim, cite the source, and say plainly when you cannot verify it.' },
    { id: 'prices', name: 'PC Price Checker', role: 'PC Price Checker', duty: 'Compare PC part prices at Philippine stores and report the totals in PHP.' },
    { id: 'copy', name: 'Email & SMS copywriter', role: 'Email & SMS copywriter', duty: 'Write short email and SMS copy in a clear voice, with a subject line when it is an email.' },
    { id: 'ghl', name: 'GoHighLevel automation helper', role: 'GoHighLevel automation helper', duty: 'Build and fix GoHighLevel workflows, pipelines, and forms, and say which step you changed.' },
    { id: 'web', name: 'Website builder', role: 'Website builder', duty: 'Design and build website pages and small fixes, and describe what changed.' },
    { id: 'image', name: 'Image maker', role: 'Image maker', duty: 'Make the picture Matthew describes, name the size and style, and do not copy someone else\'s art.' },
    { id: 'code', name: 'Code / repo helper', role: 'Code / repo helper', duty: 'Edit the repo, keep the change small, and open a pull request without merging it.' },
    { id: 'errand', name: 'General errand runner', role: 'General errand runner', duty: 'Do the odd job Matthew describes, ask one question if a missing detail would change the result, and report back short.' },
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = ROLE_PRESETS;
  else root.RolePresets = ROLE_PRESETS;
})(typeof window !== 'undefined' ? window : globalThis);
