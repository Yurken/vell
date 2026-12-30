import { isTauri } from '@tauri-apps/api/core'

type Props = { captureEnabled: boolean; lockEnabled: boolean }

export function Shortcuts({ captureEnabled, lockEnabled }: Props) {
  const mac = /Mac/.test(navigator.platform)
  const mod = mac ? '⌘' : 'Ctrl'
  const shift = mac ? '⇧' : 'Shift'
  const alt = mac ? '⌥' : 'Alt'
  const combo = (...keys: string[]) => keys.join(mac ? ' ' : ' + ')
  const shifted = mac ? combo(shift, mod) : combo(mod, shift)
  const undo = combo(mod, 'Z')
  const redo = mac ? combo(shifted, 'Z') : combo(mod, 'Y')
  const groups: [string, [string, string, string?][]][] = [
    [
      '工作区',
      [
        ['搜索', combo(mod, 'K')],
        ['切换项目', combo(shifted, 'K')],
        ['保存到本机', combo(mod, 'S')],
        ['后退', mac ? combo(mod, '[') : combo(alt, '←')],
        ['前进', mac ? combo(mod, ']') : combo(alt, '→')],
        ['上一个标签页', mac ? combo(shifted, '[') : combo(mod, shift, 'Tab')],
        ['下一个标签页', mac ? combo(shifted, ']') : combo(mod, 'Tab')],
        ['重新打开关闭的标签页', combo(shifted, 'T')],
        ['快速摘录', combo(alt, shift, 'V'), isTauri() && !captureEnabled ? '系统快捷键未启用' : undefined],
        ['锁定工作区', combo(shifted, 'L'), lockEnabled ? undefined : '应用锁未启用'],
        ['关闭弹窗或退出专注模式', 'Esc'],
      ],
    ],
    [
      '阅读',
      [
        ['在 PDF 中查找', combo(mod, 'F')],
        ['撤销标注', undo],
        ['上一页 / 下一页', '← / →'],
        ['向上 / 向下滚动', 'Page Up / Page Down'],
        ['文档开头 / 结尾', 'Home / End'],
        ['放大', combo(mod, '+')],
        ['缩小', combo(mod, '−')],
        ['缩放', combo(mod, '滚轮')],
        ['适合窗口宽度', combo(mod, '0')],
        ['图解上一步 / 下一步', '← / →'],
        ['播放 / 暂停图解', '空格'],
      ],
    ],
    [
      '笔记',
      [
        ['切换加粗', combo(mod, 'B')],
        ['切换斜体', combo(mod, 'I')],
        ['切换行内代码', combo(mod, 'E')],
        ['续写列表或引用，空行退出', 'Enter'],
      ],
    ],
    [
      '写作',
      [
        ['在光标处拆分段落', combo(mod, 'Enter')],
        ['在段首并入上一段', combo(mod, 'Backspace')],
        ['上移 / 下移段落', combo(alt, shift, '↑ / ↓')],
        ['管理段落引用', mac ? combo(alt, mod, 'C') : combo(mod, alt, 'C')],
        ['撤销', undo],
        ['重做', redo],
      ],
    ],
    [
      '思维导图',
      [
        ['添加子节点', 'Tab'],
        ['添加同级节点', 'Enter'],
        ['插入父节点', combo(mod, 'Enter')],
        ['编辑节点', 'F2'],
        ['节点内换行', combo(shift, 'Enter')],
        ['选择相邻节点', '方向键'],
        ['回到中心主题', 'Home'],
        ['删除节点和分支', 'Delete / Backspace'],
        ['缩放画布', combo(mod, '滚轮')],
        ['演示上一步 / 下一步', '← / →'],
        ['退出放映', 'Esc'],
        ['撤销', undo],
        ['重做', redo],
      ],
    ],
    [
      '绘图',
      [
        ['选择 / 平移', 'V / H'],
        ['模块 / 判断 / 运算符', 'R / D / O'],
        ['箭头连线 / 线段', 'A / L'],
        ['画笔 / 文字 / 分组框', 'P / T / F'],
        ['插入图片 / 橡皮擦', '9 / E'],
        ['连续绘制', 'Q'],
        ['临时平移', '空格拖动 / 中键拖动'],
        ['缩放画布', combo(mod, '滚轮')],
        ['放大 / 缩小', combo(mod, '+ / −')],
        ['适应画布 / 缩放到选择', combo(shift, '1 / 2')],
        ['网格吸附', combo(mod, "'")],
        ['吸附对齐', combo(alt, 'S')],
        ['跳过吸附 / 选择组内元素', combo(mod, '拖动 / 单击')],
        ['选择元素', '空格'],
        ['打开元素菜单', combo(shift, 'F10')],
        ['加选或取消选择', combo(shift, '单击')],
        ['编辑文字、标注或放置元素', 'Enter'],
        ['形状内换行', combo(shift, 'Enter')],
        ['等比绘制或缩放 / 限制方向', combo(shift, '拖动')],
        ['从中心绘制或缩放', combo(alt, '拖动')],
        ['拖动复制', combo(alt, '拖动元素')],
        ['移动所选元素', '方向键'],
        ['大步移动', combo(shift, '方向键')],
        ['按边缘对齐', combo(alt, shift, '方向键')],
        ['组合 / 取消组合', combo(mod, 'G') + ' / ' + combo(shifted, 'G')],
        ['下移 / 上移一层', combo(mod, '[ / ]')],
        ['置于底层 / 顶层', combo(shifted, '[ / ]')],
        ['选择全部元素', combo(mod, 'A')],
        ['复制 / 剪切 / 粘贴', combo(mod, 'C / X / V')],
        ['复制所选元素', combo(mod, 'D')],
        ['删除所选', 'Delete / Backspace'],
        ['返回选择工具', 'Esc'],
        ['撤销', undo],
        ['重做', redo],
      ],
    ],
    [
      '对话',
      [
        ['执行任务', 'Enter'],
        ['换行', combo(shift, 'Enter')],
        ['技能与提示模板', combo(mod, '/')],
        ['在空白行查找技能', '/'],
      ],
    ],
  ]
  return (
    <div className="shortcut-list scroller" tabIndex={0} role="region" aria-label="快捷键">
      {groups.map(([group, keys]) => (
        <section key={group}>
          <h3>{group}</h3>
          <dl>
            {keys.map(([action, key, status]) => (
              <div className="row between" key={action}>
                <dt>
                  {action}
                  {status && <span className="muted">{status}</span>}
                </dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
