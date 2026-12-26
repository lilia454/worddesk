'use strict';

// 内置专业起步词库。说明：zh 与 C 服务的判题一致，note 是作答前后可查看的课堂记法。
window.WORDDESK_STARTER_PACKS = [
  {
    name: '机械加工',
    words: [
      { en: 'tolerance', zh: '公差', note: 'tol- 承受 + -ance：允许尺寸波动的范围' },
      { en: 'fit', zh: '配合', note: '孔与轴的间隙或过盈关系；装配时的松紧' },
      { en: 'clearance', zh: '间隙', note: 'clear 清楚 + -ance：孔比轴大的空隙' },
      { en: 'interference', zh: '过盈', note: 'inter 相互：轴大孔小，压装时相互挤紧' },
      { en: 'datum', zh: '基准', note: '图纸上作为尺寸起点的点、线或面' },
      { en: 'machining', zh: '机械加工', note: '用切削、磨削等方式把毛坯加工成零件的工艺' },
      { en: 'machining allowance', zh: '加工余量', note: 'machining 加工 + allowance 预留：留给后续切削的材料层' },
      { en: 'turning', zh: '车削', note: 'turn 转动：工件旋转，车刀直线进给' },
      { en: 'milling', zh: '铣削', note: '铣刀旋转、工件进给，可加工平面和沟槽' },
      { en: 'drilling', zh: '钻孔', note: '钻头旋转并沿轴向进给，在工件上成孔' },
      { en: 'grinding', zh: '磨削', note: '砂轮高速旋转，提高精度与表面光洁度' },
      { en: 'boring', zh: '镗削', note: 'bore 孔：扩大已有孔，提高孔径精度' },
      { en: 'screw thread', zh: '螺纹', note: 'screw 螺钉 + thread 线：沿圆柱面绕出的螺旋牙型' },
      { en: 'spindle', zh: '主轴', note: 'spin 旋转：机床带动工件或刀具旋转的轴' },
      { en: 'chuck', zh: '卡盘', note: '车床上夹紧工件的装置；记“卡住”' },
      { en: 'workpiece', zh: '工件', note: 'work 加工 + piece 件：被切削加工的对象' },
      { en: 'micrometer', zh: '千分尺', note: 'micro 微 + meter 测量：用螺旋副测微小尺寸' },
      { en: 'vernier caliper', zh: '游标卡尺', note: 'vernier 游标 + caliper 卡尺：用主尺和游标测长度、内外径' },
      { en: 'surface roughness', zh: '表面粗糙度', note: 'surface 表面 + roughness 粗糙：加工表面的微观不平度' },
      { en: 'perpendicularity', zh: '垂直度', note: 'perpendicular 垂直 + -ity：两要素成直角的程度' },
      { en: 'flatness', zh: '平面度', note: 'flat 平 + -ness：实际表面对理想平面的偏离程度' },
      { en: 'operation', zh: '操作', note: '加工中的步骤或动作；车削、铣削都是切削操作' }
    ]
  },
  {
    name: '电气',
    words: [
      { en: 'voltage', zh: '电压', note: 'volt 伏特 + -age：两点之间的电势差' },
      { en: 'current', zh: '电流', note: 'curr 跑 + -ent：电荷定向移动的强弱，单位安培' },
      { en: 'resistance', zh: '电阻', note: 'resist 阻碍 + -ance：导体对电流的阻碍' },
      { en: 'impedance', zh: '阻抗', note: 'impede 阻碍：交流电路中的总阻碍，含电阻和电抗' },
      { en: 'capacitance', zh: '电容', note: 'capacity 容纳：电容器储存电荷的能力' },
      { en: 'inductance', zh: '电感', note: 'induct 引导：线圈阻碍电流变化的能力' },
      { en: 'circuit', zh: '电路', note: 'circ 环 + it 走：电流通过的闭合路径' },
      { en: 'conductor', zh: '导体', note: 'con 共同 + duct 导：容易传导电流的材料' },
      { en: 'insulator', zh: '绝缘体', note: 'insulate 隔离：几乎不导电的材料' },
      { en: 'semiconductor', zh: '半导体', note: 'semi 半 + conductor 导体：导电性介于导体与绝缘体之间' },
      { en: 'alternating current', zh: '交流电', note: 'alternating 交替：大小和方向随时间周期变化' },
      { en: 'direct current', zh: '直流电', note: 'direct 直接：电流方向不随时间变化' },
      { en: 'transformer', zh: '变压器', note: 'transform 改变：利用电磁感应改变交流电压' },
      { en: 'rectifier', zh: '整流器', note: 'rect 正 + -ify 使：把交流电变成直流电' },
      { en: 'inverter', zh: '逆变器', note: 'invert 倒转：把直流电变成交流电' },
      { en: 'contactor', zh: '接触器', note: 'contact 接触：频繁接通或分断大电流的主回路电器' },
      { en: 'relay', zh: '继电器', note: 're 再 + lay 放：用小电流控制大电流的自动开关' },
      { en: 'grounding', zh: '接地', note: 'ground 大地：把设备外壳或参考点与大地连接' },
      { en: 'circuit breaker', zh: '断路器', note: 'circuit 电路 + breaker 断开器：过载或短路时自动分断' },
      { en: 'multimeter', zh: '万用表', note: 'multi 多 + meter 表：可测电压、电流、电阻等' }
    ]
  },
  {
    name: '计算机',
    words: [
      { en: 'algorithm', zh: '算法', note: 'algor 花剌子米：解决一类问题的有限步骤' },
      { en: 'variable', zh: '变量', note: 'vary 变化 + -able：存放可变化值的命名位置' },
      { en: 'function', zh: '函数', note: '可反复调用、接收参数并返回结果的代码块' },
      { en: 'array', zh: '数组', note: '一组连续编号、同一类型的元素' },
      { en: 'pointer', zh: '指针', note: '存放内存地址的变量' },
      { en: 'stack', zh: '栈', note: '后进先出（LIFO）：像叠盘子，最后放上的先取' },
      { en: 'queue', zh: '队列', note: '先进先出（FIFO）：像排队，先来先走' },
      { en: 'recursion', zh: '递归', note: 're 再 + curs 跑：函数调用自身，必须有终止条件' },
      { en: 'compiler', zh: '编译器', note: 'com 一起 + pile 堆：把源代码翻译成机器码的程序' },
      { en: 'debug', zh: '调试', note: 'de 去掉 + bug 虫：查找并排除程序错误' },
      { en: 'cache', zh: '缓存', note: '藏在手边的高速小仓库：把常用数据放进更快的存储' },
      { en: 'database', zh: '数据库', note: 'data 数据 + base 基地：有组织、可查询的数据集合' },
      { en: 'protocol', zh: '协议', note: '通信双方共同遵守的规则、格式和顺序' },
      { en: 'bandwidth', zh: '带宽', note: 'band 带 + width 宽度：单位时间可传输的数据量上限' },
      { en: 'latency', zh: '延迟', note: 'late 晚：从发出请求到收到响应所需的时间' },
      { en: 'thread', zh: '线程', note: '进程内可独立调度的执行流；像织线一样并行推进' },
      { en: 'process', zh: '进程', note: '正在运行的程序实例，拥有独立的地址空间' },
      { en: 'deadlock', zh: '死锁', note: 'dead 死 + lock 锁：多个进程互相等待，谁也无法继续' },
      { en: 'hash', zh: '哈希', note: '把任意长度的数据映射为固定长度摘要' },
      { en: 'source code', zh: '源代码', note: 'source 源：程序员编写、尚未编译的代码' }
    ]
  },
  {
    name: '自动控制',
    words: [
      { en: 'feedback', zh: '反馈', note: '把输出量的一部分送回来与设定值比较' },
      { en: 'sensor', zh: '传感器', note: 'sens 感觉：检测物理量并转成可用信号的器件' },
      { en: 'actuator', zh: '执行器', note: 'act 动作：把控制信号变成位移、力或流量的装置' },
      { en: 'controller', zh: '控制器', note: '比较偏差、按控制规律计算并输出控制作用的装置' },
      { en: 'closed-loop control', zh: '闭环控制', note: '输出被测量并反馈回来参与控制，能自动纠正偏差' },
      { en: 'open-loop control', zh: '开环控制', note: '没有反馈，控制作用只由输入决定' },
      { en: 'setpoint', zh: '设定值', note: '希望被控量达到的目标值' },
      { en: 'error', zh: '误差', note: '设定值与实际测量值之差' },
      { en: 'overshoot', zh: '超调量', note: '响应越过稳态值后又回落的峰值' },
      { en: 'settling time', zh: '调节时间', note: '响应进入并保持在误差带内所需的时间' },
      { en: 'steady state error', zh: '稳态误差', note: '时间趋于无穷时，期望值与实际值之差' },
      { en: 'transfer function', zh: '传递函数', note: '零初始条件下，输出与输入拉普拉斯变换之比' },
      { en: 'state space', zh: '状态空间', note: '用状态向量描述系统动态的模型框架' },
      { en: 'stability', zh: '稳定性', note: '受扰后能回到或保持在平衡状态的性质' },
      { en: 'damping', zh: '阻尼', note: '抑制振动、消耗系统能量的作用' },
      { en: 'disturbance', zh: '扰动', note: '影响被控量、却非控制输入本身的外部作用' },
      { en: 'feedforward', zh: '前馈', note: '按扰动或目标预先补偿，不等偏差出现就动作' },
      { en: 'servo motor', zh: '伺服电机', note: '配合反馈装置，高精度跟踪位置或速度指令的电机' },
      { en: 'programmable logic controller', zh: '可编程逻辑控制器', note: '工业现场用循环扫描方式执行控制逻辑的装置' },
      { en: 'ladder diagram', zh: '梯形图', note: '由触点、线圈等符号组成，形似梯子的 PLC 编程图' },
      { en: 'PID controller', zh: '比例积分微分控制器', note: '按比例、积分、微分三项合成控制量的控制器' },
      { en: 'pulse width modulation', zh: '脉冲宽度调制', note: '通过改变脉冲的占空比调节等效输出的技术' }
    ]
  }
];
