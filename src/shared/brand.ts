const productName = 'PlaySpell';
const chineseName = '游诀';
const slogan = '一句话变成可玩的游戏';
const englishFullName = `${productName} AI Game Studio`;
const description = `${englishFullName} turns a single sentence into a playable Web or Godot game on your desktop.`;

export const BRAND = {
  productName,
  version: '0.2.0',
  chineseName,
  englishFullName,
  slogan,
  loadingTagline: slogan,
  windowTitle: productName,
  appId: 'ai.playspell.desktop',
  dataDirectoryDisplayName: productName,
  maintainer: 'JiangZhiliang-ai',
  about: { title: `${productName} ${chineseName}`, description },
} as const;
